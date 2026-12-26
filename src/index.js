
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

function createServer() {
  const server = new McpServer({
    name: "universal-video-production-mcp",
    version: "2.0.0"
  });

  // Shared response helper
  function response(data) {
    return {
      content: [{
        type: "text",
        text: JSON.stringify(data, null, 2)
      }]
    };
  }

  // Register a production pipeline tool.
  // Claude supplies the project data at every stage.
  function registerStageTool(
    name,
    description,
    artifactType,
    nextStage,
    backendRequired = false
  ) {
    server.registerTool(
      name,
      {
        description,
        inputSchema: {
          project_id: z.string().describe("Unique video project ID"),
          project_data: z.record(z.string(), z.any())
            .describe("Project information and results for this stage")
        }
      },
      async ({ project_id, project_data }) => {
        return response({
          project_id,
          tool: name,
          artifact_type: artifactType,
          status: backendRequired
            ? "backend_required"
            : "input_received",
          backend_required: backendRequired,
          next_stage: nextStage,
          project_data,
          message: backendRequired
            ? "Production backend must be connected before this operation can execute."
            : "Input received. Claude can use this structured result to continue the production workflow."
        });
      }
    );
  }

  // EXISTING THREE.JS TOOLS

  server.registerTool(
    "create_3d_scene",
    {
      description:
        "Create a structured Three.js 3D animation scene plan.",
      inputSchema: {
        title: z.string(),
        description: z.string(),
        style: z.string().default("Roblox-style 3D"),
        duration: z.number().default(10)
      }
    },
    async ({ title, description, style, duration }) =>
      response({
        title,
        description,
        style,
        duration,
        engine: "Three.js",
        format: "3D animation scene plan"
      })
  );

  server.registerTool(
    "get_threejs_instructions",
    {
      description:
        "Get instructions for building and animating a Three.js scene."
    },
    async () =>
      response({
        engine: "Three.js",
        instructions: [
          "Create a Three.js scene.",
          "Set up a perspective camera.",
          "Add lighting and 3D meshes.",
          "Create character groups and materials.",
          "Animate objects and characters.",
          "Render frames using a rendering loop."
        ]
      })
  );

  // UNIVERSAL VIDEO PRODUCTION TOOLS

  registerStageTool(
    "analyze_video_project",
    "Prepare the video brief, niche, audience, script, voiceover details, format and production requirements.",
    "project_analysis",
    "select_style_profile"
  );

  registerStageTool(
    "select_style_profile",
    "Select an adaptive visual style profile such as horror 2D, motion graphics, cinematic history or 3D cartoon.",
    "style_profile",
    "create_story_bible"
  );

  registerStageTool(
    "create_story_bible",
    "Define the visual identity, characters, locations, continuity rules, color palette and storytelling rules.",
    "story_bible",
    "create_storyboard"
  );

  registerStageTool(
    "create_storyboard",
    "Create the scene-by-scene visual storyboard based on the approved script and style profile.",
    "storyboard",
    "generate_shot_plan"
  );

  registerStageTool(
    "generate_shot_plan",
    "Prepare individual shots with timing, visual descriptions, animation directions, camera instructions and audio cues.",
    "shot_plan",
    "prepare_visual_assets"
  );

  registerStageTool(
    "prepare_visual_assets",
    "Prepare the asset manifest and production instructions for characters, backgrounds, props, images and 3D models. This tool does not itself generate image files.",
    "visual_asset_manifest",
    "render_video_scenes"
  );

  registerStageTool(
    "render_video_scenes",
    "Render actual video scenes using the selected 2D, motion graphics, cinematic or 3D rendering backend. Requires a connected rendering service.",
    "rendered_scenes",
    "synchronize_voiceover",
    true
  );

  registerStageTool(
    "synchronize_voiceover",
    "Prepare voiceover timing, shot synchronization and audio alignment data. Actual audio processing requires an audio backend.",
    "voiceover_sync",
    "add_captions_and_audio",
    true
  );

  registerStageTool(
    "add_captions_and_audio",
    "Prepare captions, word highlighting, music, sound effects, ambience and audio mixing instructions. Actual media processing requires a backend.",
    "audio_caption_package",
    "run_video_quality_check",
    true
  );

  registerStageTool(
    "run_video_quality_check",
    "Check rendered video files for missing scenes, timing errors, audio problems, black frames, caption issues and export integrity. Requires access to rendered media.",
    "quality_report",
    "export_final_video",
    true
  );

  registerStageTool(
    "export_final_video",
    "Encode, join and export the final MP4 video in the requested resolution, aspect ratio and frame rate. Requires a connected rendering and encoding backend.",
    "final_video",
    "completed",
    true
  );

  return server;
}

const handler = createMcpHandler(createServer);

export default {
  fetch(request, env, ctx) {
    return handler(request, env, ctx);
  }
};
