import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
	applyTodoAction,
	createTodoState,
	formatTodos,
	stateFromEntries,
	type TodoAction,
	type TodoState,
} from "../src/todo.ts";

const TodoParams = Type.Object({
	action: StringEnum(["list", "add", "toggle", "clear"] as const),
	text: Type.Optional(
		Type.String({ description: "Todo text (required for add); surrounding whitespace is trimmed" }),
	),
	id: Type.Optional(Type.Number({ description: "Todo ID (required for toggle); call list to find IDs" })),
});

export default function (pi: ExtensionAPI) {
	let state: TodoState = createTodoState();

	const reconstruct = (ctx: ExtensionContext) => {
		state = stateFromEntries(ctx.sessionManager.getBranch());
	};

	pi.on("session_start", async (_event, ctx) => reconstruct(ctx));
	pi.on("session_tree", async (_event, ctx) => reconstruct(ctx));

	pi.registerTool({
		name: "todo",
		label: "Todo",
		description:
			"Manage the session todo list. Use this for todo/task-list requests instead of files. Actions: list, add (text), toggle (id), clear.",
		promptSnippet: "Manage the session todo list: list, add (text), toggle (id), or clear items",
		promptGuidelines: [
			"Use the todo tool for requests to add, list, complete, uncomplete, or clear items in the user's todo or task list.",
			'Use the todo tool with action "list" to find item IDs before calling toggle when an item ID is not already known.',
			"Do not use the todo tool for unrelated questions or tasks, and do not store the user's todo list in files when the todo tool can handle the request.",
			"Call the todo tool's list action only when the user asks to view todos or when you need an existing item's ID; do not list before adding new items or to verify an add, toggle, or clear.",
			"If multiple todo items match the user's reference and no ID or ordinal is given, use the todo tool's list action and ask which item to change instead of guessing.",
		],
		parameters: TodoParams,
		executionMode: "sequential",

		async execute(_toolCallId, params) {
			const result = applyTodoAction(state, params.action as TodoAction, params.text, params.id);
			state = result.state;
			return {
				content: [{ type: "text", text: result.message }],
				details: result.details,
				...(result.details.error !== undefined ? { isError: true } : {}),
			};
		},
	});

	pi.registerCommand("todos", {
		description: "Show the current todo list",
		handler: async (_args, ctx) => {
			ctx.ui.notify(formatTodos(state.todos), "info");
		},
	});
}
