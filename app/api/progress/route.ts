import { z } from "zod";
import { getDatabaseBinding } from "../../../db";
import { getChatGPTUser } from "../../chatgpt-auth";

export const dynamic = "force-dynamic";

const dateSchema = z.string().date().refine(date => date >= "1900-01-01" && date <= "9999-09-30");
const minuteSchema = z.number().int().min(0).max(1440);
const waterSchema = z.number().min(0).max(100);
const mindsetSchema = z.number().int().min(0).max(1000);
const weightSchema = z.number().gt(0).max(1500);

const settingsSchema = z.strictObject({
  startDate: dateSchema,
  unit: z.enum(["lb", "kg"]),
  waterUnit: z.enum(["oz", "L"]),
  goalWeight: weightSchema.nullable(),
  cardioGoal: minuteSchema.positive().nullable(),
  waterGoal: waterSchema.positive().nullable(),
  mindsetGoal: mindsetSchema.positive().nullable(),
});

const entrySchema = z.strictObject({
  cardio: minuteSchema.nullable(),
  water: waterSchema.nullable(),
  food: z.enum(["planned", "zag"]).nullable(),
  mindset: mindsetSchema.nullable(),
  weight: weightSchema.nullable(),
  energy: z.number().int().min(1).max(10).nullable(),
  journal: z.string().trim().max(3000),
});

const writeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("settings"), settings: settingsSchema }),
  z.strictObject({ kind: z.literal("entry"), date: dateSchema, startDate: dateSchema, entry: entrySchema }),
]);

type Settings = z.infer<typeof settingsSchema>;
type Entry = z.infer<typeof entrySchema>;

const dateInCycle = (date: string, start: string) => {
  const elapsed = Date.parse(date) - Date.parse(start);
  return elapsed >= 0 && elapsed < 90 * 86_400_000;
};

const responseHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

function reply(payload: unknown, status = 200) {
  return Response.json(payload, { status, headers: responseHeaders });
}

async function readProgress(db: D1Database, userId: string) {
  const [settingsResult, entriesResult] = await db.batch([
    db.prepare(`
      SELECT start_date AS startDate, unit, water_unit AS waterUnit, goal_weight AS goalWeight,
             cardio_goal AS cardioGoal, water_goal AS waterGoal, mindset_goal AS mindsetGoal
      FROM progress_settings WHERE user_id = ?
    `).bind(userId),
    db.prepare(`
      SELECT date, cardio, water, food, mindset, weight, energy, journal
      FROM progress_entries WHERE user_id = ? ORDER BY date
    `).bind(userId),
  ]);
  const [settings] = settingsResult.results as Settings[];
  const entryRows = entriesResult.results as (Entry & { date: string })[];
  return {
    settings: settings ?? null,
    entries: Object.fromEntries(entryRows.map(({ date, ...entry }) => [date, entry])),
  };
}

async function saveSettings(db: D1Database, userId: string, settings: Settings) {
  const { startDate, unit, waterUnit, goalWeight, cardioGoal, waterGoal, mindsetGoal } = settings;
  const result = await db.prepare(`
    INSERT INTO progress_settings (user_id, start_date, unit, water_unit, goal_weight, cardio_goal, water_goal, mindset_goal)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET
      start_date = excluded.start_date,
      unit = excluded.unit,
      water_unit = excluded.water_unit,
      goal_weight = excluded.goal_weight,
      cardio_goal = excluded.cardio_goal,
      water_goal = excluded.water_goal,
      mindset_goal = excluded.mindset_goal
    WHERE progress_settings.start_date = excluded.start_date
      OR NOT EXISTS (SELECT 1 FROM progress_entries WHERE user_id = excluded.user_id)
  `).bind(userId, startDate, unit, waterUnit, goalWeight, cardioGoal, waterGoal, mindsetGoal).run();
  return result.meta.changes > 0;
}

async function saveEntry(db: D1Database, userId: string, date: string, startDate: string, entry: Entry) {
  const { cardio, water, food, mindset, weight, energy, journal } = entry;
  const blank = Object.values(entry).every(value => value === null || value === "");
  if (blank) {
    const [existing] = await db.batch([
      db.prepare("SELECT start_date FROM progress_settings WHERE user_id = ?").bind(userId),
      db.prepare("DELETE FROM progress_entries WHERE user_id = ? AND date = ?").bind(userId, date),
    ]);
    const settings = existing.results[0] as { start_date: string } | undefined;
    return dateInCycle(date, settings?.start_date ?? startDate);
  }
  const [, result] = await db.batch([
    db.prepare(`
      INSERT INTO progress_settings (user_id, start_date, unit, water_unit)
      SELECT ?, ?, 'lb', 'oz' WHERE ?
      ON CONFLICT (user_id) DO NOTHING
    `).bind(userId, startDate, Number(dateInCycle(date, startDate))),
    db.prepare(`
      INSERT INTO progress_entries (user_id, date, cardio, water, food, mindset, weight, energy, journal)
      SELECT user_id, ?, ?, ?, ?, ?, ?, ?, ?
      FROM progress_settings
      WHERE user_id = ? AND ? BETWEEN start_date AND DATE(start_date, '+89 days')
      ON CONFLICT (user_id, date) DO UPDATE SET
        cardio = excluded.cardio,
        water = excluded.water,
        food = excluded.food,
        mindset = excluded.mindset,
        weight = excluded.weight,
        energy = excluded.energy,
        journal = excluded.journal
    `).bind(date, cardio, water, food, mindset, weight, energy, journal, userId, date),
  ]);
  return result.meta.changes > 0;
}

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: "Sign in to open your dashboard." }, 401);
  try {
    return reply(await readProgress(getDatabaseBinding(), user.userId));
  } catch {
    return reply({ error: "Your progress couldn't be loaded. Please try again." }, 503);
  }
}

export async function PUT(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: "Sign in to save your progress." }, 401);
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return reply({ error: "Open your dashboard to make changes." }, 403);
  }
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    return reply({ error: "Send progress as JSON." }, 415);
  }
  if (Number(request.headers.get("content-length")) > 24_000) {
    return reply({ error: "This check-in is too long." }, 413);
  }
  const requestBody = await request.text();
  if (requestBody.length > 24_000) return reply({ error: "This check-in is too long." }, 413);
  let payload: unknown;
  try {
    payload = JSON.parse(requestBody);
  } catch {
    return reply({ error: "This check-in couldn't be read." }, 400);
  }
  const input = writeSchema.safeParse(payload);
  if (!input.success) return reply({ error: "Check the values and try again." }, 400);

  try {
    const db = getDatabaseBinding();
    const write = input.data;
    if (write.kind === "settings") {
      if (!(await saveSettings(db, user.userId, write.settings))) {
        return reply({ error: "Your start date is set by your first check-in." }, 409);
      }
    } else if (!(await saveEntry(db, user.userId, write.date, write.startDate, write.entry))) {
      return reply({ error: "Choose a date within your 90-day cycle." }, 400);
    }
    return reply(await readProgress(db, user.userId));
  } catch {
    return reply({ error: "Your changes couldn't be confirmed. Please try again." }, 503);
  }
}
