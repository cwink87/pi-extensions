import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { formatGreeting } from "../src/example.ts";

const GreetParams = Type.Object({
	name: Type.String({ description: "Name to greet" }),
});

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "example_greet",
		label: "Example Greet",
		description: "Example tool from the extension template",
		promptSnippet: "Greet a name using the example extension tool",
		promptGuidelines: [
			"Use example_greet when the user asks for an example greeting from the template extension.",
		],
		parameters: GreetParams,

		async execute(_toolCallId, params) {
			return {
				content: [{ type: "text", text: formatGreeting(params.name) }],
				details: {},
			};
		},
	});

	pi.registerCommand("example", {
		description: "Example command from the extension template",
		handler: async (_args, ctx) => {
			ctx.ui.notify(formatGreeting("world"), "info");
		},
	});
}
