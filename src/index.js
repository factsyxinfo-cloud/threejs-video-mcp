import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import puppeteer from "@cloudflare/puppeteer";
import { env } from "cloudflare:workers";

const THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js";

// Used when no scene_code is given.
// scene_code gets THREE, scene, camera, renderer and may return update(t).
const ISLAND = `
scene.background = new THREE.Color(0xffc9a0);
scene.fog = new THREE.Fog(0xffc9a0, 30, 120);
scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x664433, 1.4));
const sun = new THREE.DirectionalLight(0xffc27a, 3);
sun.position.set(-8, 6, -4); scene.add(sun);
const add = (g, color, x, y, z, parent = scene) => {
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true }));
  m.position.set(x, y, z); parent.add(m); return m;
};
const seaGeo = new THREE.PlaneGeometry(200, 200, 90, 90); seaGeo.rotateX(-Math.PI / 2);
const sea = add(seaGeo, 0x14728f, 0, 0, 0);
sea.material.roughness = 0.25; sea.material.metalness = 0.3;
add(new THREE.CylinderGeometry(5, 6, 0.8, 48), 0xe8c98a, 0, 0.1, 0);
add(new THREE.ConeGeometry(3.5, 2.2, 14), 0x2f6b2f, 0.5, 1.4, -0.8);
for (const [x, z] of [[-2.5, 1.5], [1.5, 3], [3.2, 0.5]]) {
  add(new THREE.CylinderGeometry(0.12, 0.22, 3, 8), 0x6b4527, x, 1.8, z);
  for (let i = 0; i < 8; i++) {
    const g = new THREE.Group(); g.position.set(x, 3.3, z); g.rotation.y = i * Math.PI / 4; scene.add(g);
    const leaf = add(new THREE.ConeGeometry(0.3, 1.8, 4), 0x2e8b3a, 0.8, -0.15, 0, g);
    leaf.rotation.z = -1.85; leaf.scale.z = 0.2;
  }
}
const pos = seaGeo.attributes.position;
return t => {
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, Math.sin(pos.getX(i) * 0.8 + t * 2) * 0.08 + Math.cos(pos.getZ(i) * 0.6 + t * 1.5) * 0.08);
  }
  pos.needsUpdate = true;
  const a = 0.5 + t * 0.2;
  camera.position.set(Math.sin(a) * 15, 6, Math.cos(a) * 15);
  camera.lookAt(0, 1.5, 0);
};
`;

const text = data => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const fail = message => ({ ...text({ status: "error", message }), isError: true });

// Opens a browser, builds the scene, runs job(page), always closes the browser.
async function withScene(code, width, height, job) {
  if (!env.BROWSER) throw new Error("BROWSER binding is missing. Check wrangler.jsonc.");
  const browser = await puppeteer.launch(env.BROWSER, { lab: true });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0">
      <script type="module">
        import * as THREE from "${THREE_URL}";
        window.THREE = THREE;
      </script></body></html>`, { waitUntil: "networkidle0", timeout: 30000 });
    await page.waitForFunction(() => window.THREE, { timeout: 30000 });
    await page.evaluate((src, w, h) => {
      const THREE = window.THREE;
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(50, w / h, 0.1, 1000);
      camera.position.set(7, 6, 12);
      camera.lookAt(0, 1, 0);
      const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      renderer.setSize(w, h);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      document.body.appendChild(renderer.domElement);
      const update = new Function("THREE", "scene", "camera", "renderer", src)(THREE, scene, camera, renderer);
      window.drawAt = t => {
        if (typeof update === "function") update(t);
        renderer.render(scene, camera);
      };
      window.drawAt(0);
    }, code, width, height);
    return await job(page);
  } catch (error) {
    throw new Error(error.message + (errors.length ? " | Browser: " + errors.join("; ").slice(0, 800) : ""));
  } finally {
    await browser.close();
  }
}

function createServer(origin) {
  const server = new McpServer({ name: "universal-video-production-mcp", version: "3.0.0" });

  const sceneInput = {
    scene_code: z.string().optional().describe(
      "JavaScript function body using THREE, scene, camera, renderer. Add objects and lights, then return a function update(t) with t in seconds. Omit for the default island."
    ),
    orientation: z.enum(["vertical", "landscape"]).default("vertical")
  };
  const size = o => (o === "landscape" ? [1280, 720] : [720, 1280]);

  server.registerTool("test_browser_run", {
    description: "Verify that the remote browser starts and supports WebGL."
  }, async () => {
    let browser;
    try {
      browser = await puppeteer.launch(env.BROWSER, { lab: true });
      const page = await browser.newPage();
      const graphics = await page.evaluate(() => ({
        webgl: Boolean(document.createElement("canvas").getContext("webgl")),
        webgl2: Boolean(document.createElement("canvas").getContext("webgl2"))
      }));
      return text({ status: "success", graphics });
    } catch (error) {
      return fail(error.message);
    } finally {
      if (browser) await browser.close();
    }
  });

  server.registerTool("render_threejs_preview", {
    description: "Render one still image of a Three.js scene. Use before recording a video.",
    inputSchema: { ...sceneInput, time: z.number().min(0).max(10).default(0) }
  }, async ({ scene_code, orientation, time }) => {
    try {
      const image = await withScene(scene_code || ISLAND, ...size(orientation), async page => {
        await page.evaluate(t => window.drawAt(t), time);
        return page.screenshot({ type: "jpeg", quality: 80, encoding: "base64" });
      });
      return { content: [{ type: "image", data: image, mimeType: "image/jpeg" }] };
    } catch (error) {
      return fail(error.message);
    }
  });

  server.registerTool("render_video_scenes", {
    description: "Record a Three.js animation as a silent video and return a download link valid for 24 hours.",
    inputSchema: { ...sceneInput, duration: z.number().min(1).max(10).default(6) }
  }, async ({ scene_code, orientation, duration }) => {
    if (!env.VIDEOS) return fail("VIDEOS (KV namespace) binding is missing.");
    try {
      const video = await withScene(scene_code || ISLAND, ...size(orientation), page =>
        page.evaluate(async seconds => {
          const type = ["video/mp4", "video/webm"].find(t => MediaRecorder.isTypeSupported(t));
          if (!type) throw new Error("This browser cannot record video.");
          const stream = document.querySelector("canvas").captureStream(30);
          const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4000000 });
          const parts = [];
          recorder.ondataavailable = e => parts.push(e.data);
          const stopped = new Promise(resolve => (recorder.onstop = resolve));
          const start = performance.now();
          recorder.start();
          await new Promise(resolve => {
            const loop = now => {
              const t = Math.max(0, (now - start) / 1000);
              window.drawAt(Math.min(t, seconds));
              if (t < seconds) requestAnimationFrame(loop); else resolve();
            };
            requestAnimationFrame(loop);
          });
          recorder.stop();
          await stopped;
          const url = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(new Blob(parts));
          });
          return { type, base64: url.slice(url.indexOf("base64,") + 7) };
        }, duration)
      );
      const bytes = await (await fetch("data:application/octet-stream;base64," + video.base64)).arrayBuffer();
      const file = crypto.randomUUID() + (video.type === "video/mp4" ? ".mp4" : ".webm");
      await env.VIDEOS.put(file, bytes, { expirationTtl: 86400 });
      return text({ status: "success", download_url: origin + "/video/" + file, bytes: bytes.byteLength, duration });
    } catch (error) {
      return fail(error.message);
    }
  });

  // Planning tools: they only echo the project data back.
  const stages = {
    analyze_video_project: "Prepare the video brief, audience, script and requirements.",
    select_style_profile: "Select a visual style profile.",
    create_story_bible: "Define characters, locations, palette and continuity rules.",
    create_storyboard: "Create the scene-by-scene storyboard.",
    generate_shot_plan: "Plan shots with timing, animation and camera directions.",
    prepare_visual_assets: "Prepare the asset list."
  };
  for (const [name, description] of Object.entries(stages)) {
    server.registerTool(name, {
      description,
      inputSchema: { project_id: z.string(), project_data: z.record(z.string(), z.any()) }
    }, async args => text({ tool: name, status: "input_received", ...args }));
  }

  return server;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/video/")) {
      const file = url.pathname.slice(7);
      const data = env.VIDEOS && await env.VIDEOS.get(file, "arrayBuffer");
      if (!data) return new Response("Video not found or expired", { status: 404 });
      return new Response(data, {
        headers: {
          "Content-Type": file.endsWith(".mp4") ? "video/mp4" : "video/webm",
          "Content-Disposition": 'attachment; filename="' + file + '"'
        }
      });
    }

    // Optional protection: add a secret named ACCESS_KEY, then connect with /mcp?key=YOUR_KEY
    if (env.ACCESS_KEY && url.searchParams.get("key") !== env.ACCESS_KEY) {
      return new Response("Unauthorized", { status: 401 });
    }

    return createMcpHandler(() => createServer(url.origin))(request, env, ctx);
  }
};
