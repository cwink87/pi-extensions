export interface Todo {
	id: number;
	text: string;
	done: boolean;
}

export interface TodoState {
	todos: Todo[];
	nextId: number;
}

export type TodoAction = "list" | "add" | "toggle" | "clear";

export interface TodoDetails {
	action: TodoAction;
	todos: Todo[];
	nextId: number;
	error?: string;
}

export interface TodoResult {
	state: TodoState;
	message: string;
	details: TodoDetails;
}

export interface SessionBranchEntry {
	type: string;
	message?: {
		role?: string;
		toolName?: string;
		details?: unknown;
	};
}

export function createTodoState(): TodoState {
	return { todos: [], nextId: 1 };
}

export function applyTodoAction(state: TodoState, action: TodoAction, text?: string, id?: number): TodoResult {
	switch (action) {
		case "list": {
			const nextState = cloneState(state);
			const message = nextState.todos.length
				? nextState.todos.map((todo) => `[${todo.done ? "x" : " "}] #${todo.id}: ${todo.text}`).join("\n")
				: "No todos";
			return makeResult(nextState, action, message);
		}

		case "add": {
			const trimmedText = text?.trim();
			if (!trimmedText) {
				return makeResult(cloneState(state), action, "Error: text required", "text required");
			}

			const todo: Todo = { id: state.nextId, text: trimmedText, done: false };
			const nextState: TodoState = {
				todos: [...state.todos.map(cloneTodo), todo],
				nextId: state.nextId + 1,
			};
			return makeResult(nextState, action, `Added todo #${todo.id}: ${todo.text}`);
		}

		case "toggle": {
			if (id === undefined) {
				return makeResult(cloneState(state), action, "Error: id required", "id required");
			}

			const index = state.todos.findIndex((todo) => todo.id === id);
			const todo = state.todos[index];
			if (!todo) {
				return makeResult(cloneState(state), action, `Todo #${id} not found`, `#${id} not found`);
			}

			const toggled: Todo = { ...todo, done: !todo.done };
			const todos = state.todos.map(cloneTodo);
			todos[index] = toggled;
			const nextState: TodoState = { todos, nextId: state.nextId };
			return makeResult(
				nextState,
				action,
				`Todo #${todo.id} ${toggled.done ? "completed" : "uncompleted"}`,
			);
		}

		case "clear": {
			const count = state.todos.length;
			return makeResult(createTodoState(), action, `Cleared ${count} todos`);
		}

		default: {
			const unknownAction = action as string;
			return makeResult(
				cloneState(state),
				action,
				`Unknown action: ${unknownAction}`,
				`unknown action: ${unknownAction}`,
			);
		}
	}
}

export function formatTodos(todos: readonly Todo[]): string {
	if (todos.length === 0) {
		return "No todos";
	}
	return todos.map((todo) => `${todo.done ? "✓" : "○"} #${todo.id} ${todo.text}`).join("\n");
}

export function stateFromEntries(entries: readonly SessionBranchEntry[]): TodoState {
	let state = createTodoState();

	for (const entry of entries) {
		if (entry.type !== "message") continue;
		const message = entry.message;
		if (!message || message.role !== "toolResult" || message.toolName !== "todo") continue;
		if (!isTodoDetails(message.details)) continue;

		state = {
			todos: message.details.todos.map(cloneTodo),
			nextId: message.details.nextId,
		};
	}

	return state;
}

function makeResult(state: TodoState, action: TodoAction, message: string, error?: string): TodoResult {
	const details: TodoDetails = {
		action,
		todos: state.todos.map(cloneTodo),
		nextId: state.nextId,
	};
	if (error !== undefined) {
		details.error = error;
	}
	return { state, message, details };
}

function cloneState(state: TodoState): TodoState {
	return { todos: state.todos.map(cloneTodo), nextId: state.nextId };
}

function cloneTodo(todo: Todo): Todo {
	return { id: todo.id, text: todo.text, done: todo.done };
}

function isTodoDetails(value: unknown): value is TodoDetails {
	if (typeof value !== "object" || value === null) return false;

	const candidate = value as Record<string, unknown>;
	if (
		typeof candidate.action !== "string" ||
		!["list", "add", "toggle", "clear"].includes(candidate.action) ||
		!Array.isArray(candidate.todos) ||
		typeof candidate.nextId !== "number"
	) {
		return false;
	}

	return candidate.todos.every((todo) => {
		if (typeof todo !== "object" || todo === null) return false;
		const item = todo as Record<string, unknown>;
		return typeof item.id === "number" && typeof item.text === "string" && typeof item.done === "boolean";
	});
}
