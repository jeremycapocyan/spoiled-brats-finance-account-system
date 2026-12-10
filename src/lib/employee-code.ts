// Accept old IDs during a rolling deployment; the database assigns four digits.
export const employeeCodePattern = "(?:[0-9]{4}|[A-Za-z0-9]{10})";
export const validEmployeeCode = (code: unknown): code is string =>
  typeof code === "string" && /^(?:[0-9]{4}|[A-Z0-9]{10})$/i.test(code.trim());

export function nextSampleEmployeeCode(used: string[]): string {
  const taken = new Set(used);
  for (let i = 1000; i < 11000; i++) {
    const code = String(i % 10000).padStart(4, "0");
    if (!taken.has(code)) return code;
  }
  throw new Error("All four-digit employee codes are in use.");
}
