export function failuresOf(result, budgets) {
  return Object.entries(budgets)
    .filter(([key, limit]) => result[key] > limit)
    .map(([key, limit]) => `${result.file}: ${key} ${result[key]} B > ${limit} B`);
}
