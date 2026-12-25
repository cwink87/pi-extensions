import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	pi.on("session_start", async (event, ctx) => {
		if (event.reason === "reload") {
			ctx.ui.notify("control_reload", "info");
		}
	});

	pi.on("session_tree", async (event, ctx) => {
		ctx.ui.notify(`control_tree:${event.newLeafId}`, "info");
	});

	pi.registerCommand("control_reload", {
		description: "Reload the Pi runtime for smoke tests",
		handler: async (_args, ctx) => {
			await ctx.reload();
			return;
		},
	});

	pi.registerCommand("control_navigate", {
		description: "Navigate the session tree for smoke tests",
		handler: async (args, ctx) => {
			const targetId = args.trim();
			if (!targetId) {
				ctx.ui.notify("control_navigate: target id required", "error");
				return;
			}
			const result = await ctx.navigateTree(targetId, { summarize: false });
			if (result.cancelled) {
				ctx.ui.notify("control_navigate: cancelled", "warning");
			}
		},
	});
}
