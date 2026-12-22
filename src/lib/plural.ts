/** "1 card", "3 cards". Pass `many` for words that don't just add an s. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
