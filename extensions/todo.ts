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
	text: Type.Optional(Type.String({ description: "Todo text (for add)" })),
	id: Type.Optional(Type.Number({ description: "Todo ID (for toggle)" })),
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
		description: "Manage a todo list. Actions: list, add (text), toggle (id), clear",
		parameters: TodoParams,

		async execute(_toolCallId, params) {
			const result = applyTodoAction(state, params.action as TodoAction, params.text, params.id);
			state = result.state;
			return {
				content: [{ type: "text", text: result.message }],
				details: result.details,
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
