import { integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const progressSettings = sqliteTable("progress_settings", {
  userId: text("user_id").primaryKey().notNull(),
  startDate: text("start_date").notNull(),
  unit: text("unit", { enum: ["lb", "kg"] }).notNull(),
  waterUnit: text("water_unit", { enum: ["oz", "L"] }).notNull(),
  goalWeight: real("goal_weight"),
  cardioGoal: integer("cardio_goal"),
  waterGoal: real("water_goal"),
  mindsetGoal: integer("mindset_goal"),
});

export const progressEntries = sqliteTable("progress_entries", {
  userId: text("user_id").notNull().references(() => progressSettings.userId),
  date: text("date").notNull(),
  cardio: integer("cardio"),
  water: real("water"),
  food: text("food", { enum: ["planned", "zag"] }),
  mindset: integer("mindset"),
  weight: real("weight"),
  energy: integer("energy"),
  journal: text("journal").notNull(),
}, (table) => [primaryKey({ columns: [table.userId, table.date] })]);
