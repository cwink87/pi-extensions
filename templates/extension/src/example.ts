export function formatGreeting(name: string): string {
	const trimmedName = name.trim();
	return `Hello, ${trimmedName || "world"}!`;
}
