export type Decision = "UNREVIEWED" | "SELECTED" | "REJECTED";
export type CullItem = { id: string; status: Decision };
export type CullAction = Decision | "DELETE";
