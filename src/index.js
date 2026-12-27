
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import puppeteer from "@cloudflare/puppeteer";
import { env } from "cloudflare:workers";
function createServer() {
  const server = new McpServer({
    name: "universal-video-production-mcp",
    version: "2.1.0"
  });

  function response(data) {
    return {
      content: [{
        type: "text",
        text: JSON.stringify(data, null, 2)
      }]
    };
  }

  // Test actual Cloudflare Browser Run connection
  server.registerTool(
    "test_browser_run",
    {
      description:
        "Launch Cloudflare Browser Run, open a test page, and verify remote Chromium works."
    },
    async () => {
      let browser;

      try {
        const browserBinding = env.BROWSER;
if (!browserBinding) {
  throw new Error(
    "BROWSER binding is missing. Check wrangler.jsonc."
  );
}

browser = await puppeteer.launch(env.BROWSER, {
  lab: true
});
  const page = await browser.newPage();

const webglTest = await page.evaluate(() => {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl");

  const canvas2 = document.createElement("canvas");
  const gl2 = canvas2.getContext("webgl2");

  return {
    webgl: Boolean(gl),
    webgl2: Boolean(gl2),
    renderer: gl
      ? gl.getParameter(gl.RENDERER)
      : "Unavailable"
  };
});

return response({
  status: "webgl_test",
  graphics: webglTest
});      
        await page.setContent(`
          <!DOCTYPE html>
          <html>
          <head><title>Three.js Cloud Renderer Test</title></head>
          <body style="
            background:#101827;
            color:white;
            font-family:Arial;
            text-align:center;
            padding:50px;
          ">
            <h1>Cloud Browser Connected!</h1>
            <p>Remote Chromium is running.</p>
            <p>Three.js rendering infrastructure test.</p>
          </body>
          </html>
        `);

        const result = await page.evaluate(() => ({
          title: document.title,
          userAgent: navigator.userAgent,
          browserReady: document.readyState === "complete"
        }));

        return response({
          status: "success",
          webgl_test: webglTest,
          browser: "Cloudflare Browser Run",
          engine: "Chromium",
          result,
          message:
            "Remote browser launched and executed JavaScript successfully."
        });

      } catch (error) {
        return response({
          status: "error",
          message: error.message
        });

      } finally {
        if (browser) {
          await browser.close();
        }
      }
    }
  );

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
          project_id: z.string(),
          project_data: z.record(z.string(), z.any())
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
            ? "A production backend is not yet implemented for this operation."
            : "Project data received successfully."
        });
      }
    );
  }
// THREE.JS CLOUD SCENE PREVIEW TOOL

server.registerTool(
  "render_threejs_preview",
  {
    description:
      "Create and render a real Three.js 3D scene in Cloudflare Browser Run.",
    inputSchema: {
      description: z.string().default("A colorful 3D island"),
      style: z.string().default("Roblox-style 3D")
    }
  },
  async ({ description, style }) => {
    let browser;

    try {
      browser = await puppeteer.launch(env.BROWSER);

      const page = await browser.newPage();
const browserErrors = [];

page.on("pageerror", error => {
  browserErrors.push(error.message);
});

page.on("console", message => {
  if (message.type() === "error") {
    browserErrors.push(message.text());
  }
});

page.on("requestfailed", request => {
  browserErrors.push(
    "Request failed: " + request.url()
  );
});
      await page.setViewport({
        width: 1280,
        height: 720,
        deviceScaleFactor: 1
      });

      await page.setContent(`
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body { margin: 0; overflow: hidden; background: #87ceeb; }
            canvas { display: block; }
          </style>
        </head>
        <body>
          <script type="module">
            import * as THREE from
              "https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js";

            const scene = new THREE.Scene();
            scene.background = new THREE.Color(0x87ceeb);

            const camera = new THREE.PerspectiveCamera(
              60, 1280 / 720, 0.1, 1000
            );
            camera.position.set(7, 6, 9);
            camera.lookAt(0, 1, 0);

            const renderer = new THREE.WebGLRenderer({
              antialias: true
            });
            renderer.setSize(1280, 720);
            document.body.appendChild(renderer.domElement);

            scene.add(new THREE.HemisphereLight(0xffffff, 0x557755, 2));

            const sun = new THREE.DirectionalLight(0xffffff, 3);
            sun.position.set(5, 10, 7);
            scene.add(sun);

            const ground = new THREE.Mesh(
              new THREE.BoxGeometry(12, 0.5, 12),
              new THREE.MeshStandardMaterial({ color: 0x38a852 })
            );
            ground.position.y = -0.25;
            scene.add(ground);

            const cube = new THREE.Mesh(
              new THREE.BoxGeometry(2, 2, 2),
              new THREE.MeshStandardMaterial({ color: 0xff5533 })
            );
            cube.position.y = 1;
            scene.add(cube);

            window.renderFrame = () => {
              renderer.render(scene, camera);
              return true;
            };

            window.renderFrame();
            window.sceneReady = true;
          </script>
        </body>
        </html>
      `, {
        waitUntil: "networkidle0",
        timeout: 30000
      });
try {
  await page.waitForFunction(
    () => window.sceneReady === true,
    { timeout: 30000 }
  );
} catch (error) {
  throw new Error(
    "Three.js scene failed to load. Browser errors: " +
    JSON.stringify(browserErrors) +
    ". Original error: " + error.message
  );
}

      const screenshot = await page.screenshot({
        type: "png",
        encoding: "base64"
      });

      return response({
        status: "success",
        description,
        style,
        engine: "Three.js",
        rendering: "Cloudflare Browser Run",
        image_format: "PNG",
        image_base64: screenshot,
        message: "Three.js 3D scene rendered successfully."
      });

    } catch (error) {
      return response({
        status: "error",
        message: error.message
      });

    } finally {
      if (browser) {
        await browser.close();
      }
    }
  }
);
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
    "Prepare the asset manifest and production instructions for characters, backgrounds, props, images and 3D models.",
    "visual_asset_manifest",
    "render_video_scenes"
  );

  registerStageTool(
    "render_video_scenes",
    "Render actual video scenes using a connected rendering backend. Browser connection is being tested; video rendering is not yet implemented.",
    "rendered_scenes",
    "synchronize_voiceover",
    true
  );

  registerStageTool(
    "synchronize_voiceover",
    "Prepare voiceover timing and audio alignment. Actual audio processing requires an audio backend.",
    "voiceover_sync",
    "add_captions_and_audio",
    true
  );

  registerStageTool(
    "add_captions_and_audio",
    "Prepare captions, music, sound effects and audio mixing instructions. Actual processing requires an audio backend.",
    "audio_caption_package",
    "run_video_quality_check",
    true
  );

  registerStageTool(
    "run_video_quality_check",
    "Check rendered video files for timing, audio, caption and export issues. Requires rendered media.",
    "quality_report",
    "export_final_video",
    true
  );

  registerStageTool(
    "export_final_video",
    "Encode and export the final video. A video encoding and storage backend is not yet implemented.",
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
