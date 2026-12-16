export function createSingleFlight(task) {
  let inFlight = null;

  return function runSingleFlight() {
    if (inFlight) return inFlight;

    const pending = Promise.resolve().then(task);
    inFlight = pending.finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
}
