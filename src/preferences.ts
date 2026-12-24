import type { Sqlite } from "./database.js";
import { parseInput, preferencesPatch, type Preferences } from "./domain.js";

const defaults: Preferences = {
  approach: "ask",
  naming: "offer",
  parts_show_up_as: null,
  notes: null,
  updated_at: null,
};

/** The one set of preferences a journal has. */
export class PreferenceStore {
  constructor(
    private readonly db: Sqlite,
    private readonly now: () => string,
  ) {}

  get(): Preferences {
    const row = this.db
      .prepare(
        "SELECT approach,naming,parts_show_up_as,notes,updated_at FROM preferences",
      )
      .get() as Preferences | undefined;
    return row ?? { ...defaults };
  }

  update(input: unknown): Preferences {
    const next = {
      ...this.get(),
      ...parseInput(preferencesPatch, input),
      updated_at: this.now(),
    };
    this.db
      .prepare(
        "INSERT OR REPLACE INTO preferences(id,approach,naming,parts_show_up_as,notes,updated_at) VALUES(1,?,?,?,?,?)",
      )
      .run(
        next.approach,
        next.naming,
        next.parts_show_up_as,
        next.notes,
        next.updated_at,
      );
    return this.get();
  }
}
