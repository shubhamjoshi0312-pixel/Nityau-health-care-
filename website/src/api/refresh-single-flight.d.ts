export function createSingleFlight<T>(task: () => Promise<T>): () => Promise<T>;
