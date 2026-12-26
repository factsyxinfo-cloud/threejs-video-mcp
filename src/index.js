
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

function createServer() {
  const server = new McpServer({
    name: "threejs-video-mcp",
    version: "1.0.0"
  });

  server.registerTool(
    "create_3d_scene",
    {
      description:
        "Create a structured Three.js 3D animation scene plan for a video.",
      inputSchema: {
        title: z.string().describe("Scene title"),
        description: z.string().describe("What happens in the scene"),
        style: z.string().default("Roblox-style 3D"),
        duration: z.number().default(10)
      }
    },
    async ({ title, description, style, duration }) => ({
      content: [{
        type: "text",
        text: JSON.stringify({
          title,
          description,
          style,
          duration,
          engine: "Three.js",
          format: "3D animation scene plan"
        }, null, 2)
      }]
    })
  );

  server.registerTool(
    "get_threejs_instructions",
    {
      description:
        "Get instructions for building and animating a Three.js scene."
    },
    async () => ({
      content: [{
        type: "text",
        text:
          "Use Three.js with a perspective camera, scene lighting, " +
          "3D meshes, materials, character groups, animation loops, " +
          "and camera positioning. Use requestAnimationFrame " +
          "to animate the scene."
      }]
    })
  );

  return server;
}

const handler = createMcpHandler(createServer);

export default {
  fetch(request, env, ctx) {
    return handler(request, env, ctx);
  }
};
