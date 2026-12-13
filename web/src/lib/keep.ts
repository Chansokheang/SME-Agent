/**
 * For a state setter: the fresh value, or the one already on screen when nothing in it changed. Lists and
 * chats are read again every few seconds; an unchanged answer then redraws nothing (no stutter).
 */
export function keep<T>(next: T): <P>(was: P) => P | T {
  return (was) => (was != null && next != null && JSON.stringify(was) === JSON.stringify(next) ? was : next);
}
