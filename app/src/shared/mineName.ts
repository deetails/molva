/**
 * Whose microphone the recording is: "You" unless the person asked for their name to stand in for it
 * (Settings → Recording & notes → "Use my name instead of You"). Read each time, so a change counts at once.
 */

let nameOf = (): string => ''

export const setMineName = (f: () => string): void => { nameOf = f }

/** the name to show for the person's own mic line; '' when the setting is off or no name is known */
export const mineName = (): string => {
  try { return nameOf().replace(/\s+/g, ' ').trim() } catch { return '' }
}

/** "You" (already translated by the caller) or the person's name */
export const mineLabel = (fallback: string): string => mineName() || fallback
