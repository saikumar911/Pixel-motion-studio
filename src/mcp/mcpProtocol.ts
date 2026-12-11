import { MCP_BUILTIN_PALETTES, executeMcpTool } from './mcpEngine.ts';
import {
  buildGifExport,
  buildPngExport,
  buildProjectFileExport,
  buildSpritesheetZipExport,
} from './serverRenderer.ts';
import type { PixelMotionProject } from '../types/studio.ts';

export const SUPPORTED_MCP_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_project_state',
    description:
      'Inspect the current PixelMotion Studio project canvas settings, scene hierarchy, objects, bones, animations, and palettes.',
    inputSchema: {
      type: 'object',
      properties: {
        includeImages: {
          type: 'boolean',
          description: 'Include base64 PNG data URLs in the response (default false to save tokens).',
        },
      },
    },
  },
  {
    name: 'create_project',
    description: 'Create a fresh 2D, 3D, or Mixed PixelMotion Studio canvas project.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Project name' },
        width: { type: 'number', description: 'Canvas width in pixels (8..1920, default 128)' },
        height: { type: 'number', description: 'Canvas height in pixels (8..1080, default 128)' },
        type: { type: 'string', enum: ['2d', '3d', 'mixed'], description: 'Workspace type' },
        fps: { type: 'number', description: 'Default timeline FPS (1..60, default 12)' },
        backgroundColor: { type: 'string', description: 'Hex background color (e.g. #181425)' },
        transparentBackground: { type: 'boolean', description: 'Transparent canvas background' },
        gridSize: { type: 'number', description: 'Grid size in pixels (default 8)' },
      },
    },
  },
  {
    name: 'create_character',
    description:
      'Create a complete, bone-rigged, animated 2D pixel-art character with layered pixel PNG sprites (head, torso, legs, weapon arm), hierarchical bones, Two-Bone IK on the weapon hand, and Idle + Walk animation clips.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Character name (e.g. "Shadow Ninja", "Arcane Mage")' },
        archetype: {
          type: 'string',
          enum: ['knight', 'ninja', 'mage', 'robot', 'slime', 'ranger', 'custom'],
          description: 'Visual archetype template',
        },
        weapon: {
          type: 'string',
          enum: ['sword', 'staff', 'katana', 'blaster', 'bow', 'none'],
          description: 'Weapon held in the IK arm',
        },
        palette: {
          type: 'object',
          description: 'Optional hex color overrides',
          properties: {
            primary: { type: 'string' },
            secondary: { type: 'string' },
            accent: { type: 'string' },
            skin: { type: 'string' },
            outline: { type: 'string' },
            eye: { type: 'string' },
          },
        },
        x: { type: 'number', description: 'Hip root X position in canvas pixels' },
        y: { type: 'number', description: 'Hip root Y position in canvas pixels' },
        scale: { type: 'number', description: 'Character scale multiplier (0.25..4, default 1)' },
        withAnimations: { type: 'boolean', description: 'Generate Idle and Walk bone keyframes (default true)' },
        layerName: { type: 'string', description: 'Optional scene layer name' },
      },
      required: ['name'],
    },
  },
  {
    name: 'draw_pixel_sprite',
    description:
      'Create or replace a custom pixel-art PNG sprite object in the scene using either an ASCII pixel grid + color palette map, geometric pixel primitives, or both.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Sprite object name' },
        objectId: { type: 'string', description: 'Optional existing sprite objectId to overwrite' },
        parentId: { type: 'string', description: 'Optional parent bone, container, or layer ID' },
        x: { type: 'number', description: 'Center X in parent/canvas coordinates' },
        y: { type: 'number', description: 'Center Y in parent/canvas coordinates' },
        scale: { type: 'number', description: 'Uniform scale (default 1)' },
        rotation: { type: 'number', description: 'Rotation in degrees' },
        zOrder: { type: 'number', description: 'Render Z order' },
        width: { type: 'number', description: 'Canvas width if using primitives (1..512)' },
        height: { type: 'number', description: 'Canvas height if using primitives (1..512)' },
        backgroundColor: { type: 'string', description: 'Optional fill hex color' },
        rows: {
          type: 'array',
          items: { type: 'string' },
          description: 'ASCII pixel art rows where each character maps to a color in palette (e.g. "...##...").',
        },
        palette: {
          type: 'object',
          description: 'Map of single-character keys in rows to hex colors or null for transparent (e.g. {".":"#00000000","#":"#181425","A":"#feae34"}).',
        },
        primitives: {
          type: 'array',
          description: 'Optional list of pixel drawing primitives (pixel, rect, circle, ellipse, line, clear).',
          items: { type: 'object' },
        },
      },
    },
  },
  {
    name: 'edit_sprite_pixels',
    description: 'Paint additional pixels or shapes onto an existing PNG sprite object in the scene.',
    inputSchema: {
      type: 'object',
      properties: {
        objectId: { type: 'string', description: 'Target image object ID' },
        primitives: {
          type: 'array',
          description: 'Drawing commands: {kind:"pixel"|"rect"|"circle"|"ellipse"|"line"|"clear", ...}',
          items: { type: 'object' },
        },
      },
      required: ['objectId', 'primitives'],
    },
  },
  {
    name: 'create_object',
    description:
      'Create any PixelMotion scene node: shape, text, gradient, light2d, particle emitter, camera2d, model3d, layer2d, layer3d, or container.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['layer2d', 'layer3d', 'container', 'shape', 'text', 'gradient', 'light2d', 'particle', 'camera2d', 'model3d'],
        },
        name: { type: 'string' },
        parentId: { type: 'string' },
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number' },
        height: { type: 'number' },
        rotation: { type: 'number' },
        zOrder: { type: 'number' },
        shapeType: { type: 'string', enum: ['rect', 'rounded-rect', 'circle', 'ellipse', 'line'] },
        fillColor: { type: 'string' },
        strokeColor: { type: 'string' },
        strokeWidth: { type: 'number' },
        text: { type: 'string' },
        fontSize: { type: 'number' },
        gradientType: { type: 'string', enum: ['linear', 'radial', 'conic'] },
        colorStart: { type: 'string' },
        colorEnd: { type: 'string' },
        angle: { type: 'number' },
        lightType: { type: 'string', enum: ['point', 'directional'] },
        color: { type: 'string' },
        intensity: { type: 'number' },
        range: { type: 'number' },
        preset: { type: 'string', enum: ['fire', 'smoke', 'sparks', 'rain', 'snow', 'magic', 'dust'] },
        emissionRate: { type: 'number' },
        zoom: { type: 'number' },
        proceduralPreset: { type: 'string', enum: ['knight', 'mecha', 'crystal'] },
      },
      required: ['kind'],
    },
  },
  {
    name: 'update_transform',
    description: 'Move, resize, rotate, scale, re-parent, or change opacity/visibility/zOrder of any object.',
    inputSchema: {
      type: 'object',
      properties: {
        objectId: { type: 'string' },
        name: { type: 'string' },
        parentId: { type: 'string' },
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number' },
        height: { type: 'number' },
        rotation: { type: 'number' },
        scaleX: { type: 'number' },
        scaleY: { type: 'number' },
        skewX: { type: 'number' },
        skewY: { type: 'number' },
        pivotX: { type: 'number' },
        pivotY: { type: 'number' },
        zOrder: { type: 'number' },
        opacity: { type: 'number' },
        visible: { type: 'boolean' },
      },
      required: ['objectId'],
    },
  },
  {
    name: 'create_bone',
    description: 'Create a 2D skeletal bone for character or prop rigging and optionally attach existing sprite objects.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        parentId: { type: 'string' },
        x: { type: 'number' },
        y: { type: 'number' },
        rotation: { type: 'number' },
        length: { type: 'number' },
        ikTargetEnabled: { type: 'boolean' },
        ikTargetX: { type: 'number' },
        ikTargetY: { type: 'number' },
        ikBendDirection: { type: 'number', enum: [1, -1] },
        attachObjectIds: { type: 'array', items: { type: 'string' } },
      },
      required: ['name'],
    },
  },
  {
    name: 'solve_bone_ik',
    description: 'Move a bone Two-Bone IK target to (targetX, targetY) and solve parent/child joint rotations.',
    inputSchema: {
      type: 'object',
      properties: {
        boneId: { type: 'string' },
        targetX: { type: 'number' },
        targetY: { type: 'number' },
        bendDirection: { type: 'number', enum: [1, -1] },
      },
      required: ['boneId', 'targetX', 'targetY'],
    },
  },
  {
    name: 'apply_pixel_shader',
    description:
      'Apply deterministic PixelMotion pixel-art shader effects (pixelation, palette indexation, Bayer dithering, outer/inner outlines, color adjustments, water/shockwave distortion) to an object.',
    inputSchema: {
      type: 'object',
      properties: {
        objectId: { type: 'string' },
        preset: { type: 'string', enum: ['retro-dither', 'gameboy-lcd', 'crisp-sprite', 'water-shimmer'] },
        enabled: { type: 'boolean' },
        pixelSize: { type: 'number' },
        paletteId: { type: 'string', enum: ['endesga-32', 'pico-8', 'sweetie-16', 'gameboy-dmg', 'pixelmotion-studio'] },
        customPalette: { type: 'array', items: { type: 'string' } },
        ditherAlgorithm: { type: 'string', enum: ['none', 'bayer2', 'bayer4', 'bayer8', 'ordered', 'dot', 'hline', 'vline', 'simple'] },
        ditherAmount: { type: 'number' },
        outerOutline: { type: 'boolean' },
        innerOutline: { type: 'boolean' },
        outlineColor: { type: 'string' },
        outlineThickness: { type: 'number' },
        brightness: { type: 'number' },
        contrast: { type: 'number' },
        saturation: { type: 'number' },
        waterDistortion: { type: 'number' },
        shockwaveDistortion: { type: 'number' },
        colorCyclingSpeed: { type: 'number' },
        pixelPolish: { type: 'boolean' },
      },
      required: ['objectId'],
    },
  },
  {
    name: 'create_animation',
    description: 'Create a new animation timeline clip and make it active.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        folder: { type: 'string' },
        durationFrames: { type: 'number' },
        fps: { type: 'number' },
        loop: { type: 'boolean' },
      },
      required: ['name'],
    },
  },
  {
    name: 'add_keyframe',
    description: 'Add or update a timeline keyframe for any object transform or shader property.',
    inputSchema: {
      type: 'object',
      properties: {
        objectId: { type: 'string' },
        animationId: { type: 'string', description: 'Optional clip ID (defaults to active clip)' },
        property: {
          type: 'string',
          enum: ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'skewX', 'opacity', 'pixelSize', 'ditherAmount', 'colorCycle'],
        },
        frame: { type: 'number' },
        value: { type: 'number' },
        easing: { type: 'string', enum: ['linear', 'step', 'ease-in', 'ease-out', 'ease-in-out'] },
      },
      required: ['objectId', 'property', 'frame', 'value'],
    },
  },
  {
    name: 'delete_object',
    description: 'Delete an object (and any child objects) from the scene.',
    inputSchema: {
      type: 'object',
      properties: {
        objectId: { type: 'string' },
      },
      required: ['objectId'],
    },
  },
  {
    name: 'export_project_file',
    description:
      'Export the current PixelMotion Studio project as a downloadable .pixelmotion (or .pixemotion) file, plus a direct clickable Open-in-Studio link so the user can open and edit it in PixelMotion Studio.',
    inputSchema: {
      type: 'object',
      properties: {
        filename: { type: 'string', description: 'Optional output filename (e.g. "knight_hero.pixelmotion" or "knight_hero.pixemotion")' },
        extension: {
          type: 'string',
          enum: ['pixelmotion', 'pixemotion'],
          description: 'Project file extension (default "pixelmotion"; use "pixemotion" if requested).',
        },
      },
    },
  },
  {
    name: 'export_asset',
    description:
      'Render and export the current character, scene, or animation to a downloadable PNG, animated GIF, Spritesheet ZIP (PNG + JSON + .pixelmotion), or .pixelmotion/.pixemotion project file. Returns direct clickable downloadUrl and openInStudioUrl links.',
    inputSchema: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: ['png', 'gif', 'spritesheet', 'pixelmotion', 'pixemotion'],
          description: 'Output export format (default "spritesheet")',
        },
        filename: { type: 'string', description: 'Optional base filename' },
        animationName: { type: 'string', description: 'Optional clip name (e.g. "Idle", "Walk")' },
        animationId: { type: 'string', description: 'Optional clip ID' },
        frame: { type: 'number', description: 'Frame index for PNG export (default 0)' },
        scale: { type: 'number', description: 'Integer pixel upscale factor 1..8 (default 2)' },
        transparent: { type: 'boolean', description: 'Transparent background (default true)' },
        backgroundColor: { type: 'string', description: 'Hex background color when transparent=false' },
        fps: { type: 'number', description: 'FPS override for GIF export' },
        loop: { type: 'boolean', description: 'Loop GIF forever (default true)' },
        cols: { type: 'number', description: 'Spritesheet columns (default 6)' },
        margin: { type: 'number', description: 'Spritesheet outer margin in px (default 0)' },
        padding: { type: 'number', description: 'Spritesheet frame padding in px (default 2)' },
        includeProjectFile: {
          type: 'boolean',
          description: 'Include .pixelmotion project file inside spritesheet ZIP (default true)',
        },
      },
      required: ['format'],
    },
  },
];

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface DownloadRegistrationResult {
  downloadUrl: string;
  openInStudioUrl?: string;
  filename: string;
  sizeBytes: number;
  expiresAt: number;
}

export interface WorkspaceAccessor {
  getProject: () => PixelMotionProject;
  setProject: (proj: PixelMotionProject, summary: string, toolName: string) => void;
  recordActivity?: (summary: string, toolName: string) => void;
  registerDownload?: (params: {
    filename: string;
    contentType: string;
    data: Buffer;
    isProjectJson: boolean;
  }) => DownloadRegistrationResult;
}

export async function handleMcpJsonRpc(
  req: JsonRpcRequest,
  accessor: WorkspaceAccessor
): Promise<JsonRpcResponse | null> {
  const id = req.id !== undefined ? req.id : null;
  const isNotification = req.id === undefined || req.method.startsWith('notifications/');

  if (req.method === 'notifications/initialized' || req.method === 'notifications/cancelled') {
    return null;
  }

  try {
    switch (req.method) {
      case 'initialize': {
        const clientProto = typeof req.params?.protocolVersion === 'string' ? req.params.protocolVersion : '2025-03-26';
        const negotiated = (SUPPORTED_MCP_PROTOCOL_VERSIONS as readonly string[]).includes(clientProto)
          ? clientProto
          : SUPPORTED_MCP_PROTOCOL_VERSIONS[0];

        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: negotiated,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false },
            },
            serverInfo: {
              name: 'PixelMotion Studio MCP',
              version: '1.1.0',
            },
            instructions:
              'Use create_character for rigged animated 2D characters, draw_pixel_sprite for custom ASCII/primitive pixel art, create_object for lighting/particles/shapes/text/3D models, and apply_pixel_shader + add_keyframe to stylize and animate. When the user wants to download or open their creation, call export_project_file (.pixelmotion or .pixemotion) or export_asset (png, gif, spritesheet zip) and present the returned downloadUrl and openInStudioUrl as clickable Markdown links.',
          },
        };
      }

      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };

      case 'tools/list':
        return {
          jsonrpc: '2.0',
          id,
          result: { tools: MCP_TOOLS },
        };

      case 'tools/call': {
        const toolName = typeof req.params?.name === 'string' ? req.params.name : '';
        const args = (req.params?.arguments && typeof req.params.arguments === 'object'
          ? req.params.arguments
          : {}) as Record<string, unknown>;

        if (!toolName) {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'Missing tool name in params.name' },
          };
        }

        if (toolName === 'export_project_file' || toolName === 'export_asset') {
          const project = accessor.getProject();
          const requestedFormat =
            toolName === 'export_project_file'
              ? args.extension === 'pixemotion' ||
                (typeof args.filename === 'string' && /\.pixemotion$/i.test(args.filename.trim()))
                ? 'pixemotion'
                : 'pixelmotion'
              : typeof args.format === 'string'
              ? args.format.toLowerCase()
              : 'spritesheet';

          const filenameArg = typeof args.filename === 'string' ? args.filename : undefined;
          let artifact;

          if (requestedFormat === 'pixelmotion' || requestedFormat === 'pixemotion') {
            artifact = buildProjectFileExport(project, {
              filename: filenameArg,
              extension: requestedFormat === 'pixemotion' ? 'pixemotion' : 'pixelmotion',
            });
          } else if (requestedFormat === 'png') {
            artifact = buildPngExport(project, {
              filename: filenameArg,
              frame: typeof args.frame === 'number' ? args.frame : 0,
              animationId: typeof args.animationId === 'string' ? args.animationId : undefined,
              animationName: typeof args.animationName === 'string' ? args.animationName : undefined,
              scale: typeof args.scale === 'number' ? args.scale : 2,
              transparent: typeof args.transparent === 'boolean' ? args.transparent : undefined,
              backgroundColor: typeof args.backgroundColor === 'string' ? args.backgroundColor : undefined,
            });
          } else if (requestedFormat === 'gif') {
            artifact = buildGifExport(project, {
              filename: filenameArg,
              animationId: typeof args.animationId === 'string' ? args.animationId : undefined,
              animationName: typeof args.animationName === 'string' ? args.animationName : undefined,
              scale: typeof args.scale === 'number' ? args.scale : 2,
              fps: typeof args.fps === 'number' ? args.fps : undefined,
              transparent: typeof args.transparent === 'boolean' ? args.transparent : undefined,
              backgroundColor: typeof args.backgroundColor === 'string' ? args.backgroundColor : undefined,
              loop: typeof args.loop === 'boolean' ? args.loop : undefined,
            });
          } else if (requestedFormat === 'spritesheet') {
            artifact = await buildSpritesheetZipExport(project, {
              filename: filenameArg,
              animationId: typeof args.animationId === 'string' ? args.animationId : undefined,
              animationName: typeof args.animationName === 'string' ? args.animationName : undefined,
              scale: typeof args.scale === 'number' ? args.scale : 2,
              cols: typeof args.cols === 'number' ? args.cols : 6,
              margin: typeof args.margin === 'number' ? args.margin : 0,
              padding: typeof args.padding === 'number' ? args.padding : 2,
              transparent: typeof args.transparent === 'boolean' ? args.transparent : undefined,
              backgroundColor: typeof args.backgroundColor === 'string' ? args.backgroundColor : undefined,
              includeProjectFile: typeof args.includeProjectFile === 'boolean' ? args.includeProjectFile : true,
            });
          } else {
            throw new Error(`Unsupported export format "${requestedFormat}". Use png, gif, spritesheet, pixelmotion, or pixemotion.`);
          }

          if (!accessor.registerDownload) {
            throw new Error('Download hosting is not configured on this transport.');
          }

          const registered = accessor.registerDownload({
            filename: artifact.filename,
            contentType: artifact.contentType,
            data: artifact.data,
            isProjectJson: artifact.isProjectJson,
          });

          // Also register a paired project link when exporting PNG/GIF/Spritesheet so user can open directly in Studio
          let openInStudioUrl = registered.openInStudioUrl;
          let projectDownloadUrl: string | undefined;
          if (!artifact.isProjectJson) {
            const projArtifact = buildProjectFileExport(project, { filename: filenameArg, extension: 'pixelmotion' });
            const projReg = accessor.registerDownload({
              filename: projArtifact.filename,
              contentType: projArtifact.contentType,
              data: projArtifact.data,
              isProjectJson: true,
            });
            openInStudioUrl = projReg.openInStudioUrl;
            projectDownloadUrl = projReg.downloadUrl;
          }

          const summary = `Exported ${artifact.filename} (${Math.max(1, Math.round(registered.sizeBytes / 1024))} KB).`;
          accessor.recordActivity?.(summary, toolName);

          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(
                    {
                      ok: true,
                      tool: toolName,
                      summary,
                      filename: registered.filename,
                      contentType: artifact.contentType,
                      sizeBytes: registered.sizeBytes,
                      downloadUrl: registered.downloadUrl,
                      ...(projectDownloadUrl ? { projectFileDownloadUrl: projectDownloadUrl } : {}),
                      ...(openInStudioUrl ? { openInStudioUrl } : {}),
                      expiresAt: new Date(registered.expiresAt).toISOString(),
                      metadata: artifact.metadata,
                      hint: 'Share downloadUrl and openInStudioUrl with the user as clickable Markdown links.',
                    },
                    null,
                    2
                  ),
                },
              ],
              isError: false,
            },
          };
        }

        const outcome = executeMcpTool(accessor.getProject(), toolName, args);
        if (outcome.changed) {
          accessor.setProject(outcome.project, outcome.summary, toolName);
        }

        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    ok: true,
                    tool: toolName,
                    summary: outcome.summary,
                    ...(outcome.data ? { data: outcome.data } : {}),
                  },
                  null,
                  2
                ),
              },
            ],
            isError: false,
          },
        };
      }

      case 'resources/list':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            resources: [
              {
                uri: 'pixelmotion://project/current',
                name: 'Active PixelMotion Project',
                description: 'JSON scene hierarchy, settings, bones, and animations (images omitted)',
                mimeType: 'application/json',
              },
              {
                uri: 'pixelmotion://palettes',
                name: 'Built-in Pixel Palettes',
                description: 'Endesga 32, PICO-8, Sweetie 16, GameBoy DMG, and PixelMotion 12 hex palettes',
                mimeType: 'application/json',
              },
              {
                uri: 'pixelmotion://guide',
                name: 'PixelMotion Authoring Guide',
                description: 'Coordinate conventions, bone rigging patterns, and shader recipes',
                mimeType: 'text/markdown',
              },
            ],
          },
        };

      case 'resources/read': {
        const uri = typeof req.params?.uri === 'string' ? req.params.uri : '';
        if (uri === 'pixelmotion://project/current') {
          const state = executeMcpTool(accessor.getProject(), 'get_project_state', { includeImages: false });
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(state.data, null, 2),
                },
              ],
            },
          };
        }
        if (uri === 'pixelmotion://palettes') {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(MCP_BUILTIN_PALETTES, null, 2),
                },
              ],
            },
          };
        }
        if (uri === 'pixelmotion://guide') {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [
                {
                  uri,
                  mimeType: 'text/markdown',
                  text: [
                    '# PixelMotion Studio MCP Guide',
                    '- Canvas origin `(0, 0)` is top-left. Default canvas is `128x128` centered near `(64, 64)`.',
                    '- Use `create_character` to spawn a fully rigged 7-bone + IK character with Idle and Walk clips.',
                    '- Use `draw_pixel_sprite` with an ASCII `rows` array + `palette` hex map for custom pixel art.',
                    '- Pair `light2d` + `particle` + `apply_pixel_shader` (`retro-dither` or `crisp-sprite`) for polished game scenes.',
                    '- Use `export_project_file` (`.pixelmotion` or `.pixemotion`) or `export_asset` (`png`, `gif`, `spritesheet`) to generate direct clickable downloadUrl and openInStudioUrl links for the user.',
                  ].join('\n'),
                },
              ],
            },
          };
        }
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown resource URI: ${uri}` },
        };
      }

      case 'prompts/list':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            prompts: [
              {
                name: 'create_rigged_character',
                description: 'Design and spawn a rigged, animated 2D pixel character in PixelMotion Studio',
                arguments: [
                  { name: 'theme', description: 'Character theme (e.g. cyber samurai, forest druid)', required: true },
                ],
              },
            ],
          },
        };

      case 'prompts/get': {
        const promptName = typeof req.params?.name === 'string' ? req.params.name : '';
        if (promptName === 'create_rigged_character') {
          const theme = typeof req.params?.arguments === 'object' && req.params.arguments
            ? String((req.params.arguments as Record<string, unknown>).theme ?? 'pixel hero')
            : 'pixel hero';
          return {
            jsonrpc: '2.0',
            id,
            result: {
              description: 'Create a rigged character in PixelMotion Studio',
              messages: [
                {
                  role: 'user',
                  content: {
                    type: 'text',
                    text: `Inspect get_project_state, then build a rigged pixel-art character for "${theme}" using create_character or custom draw_pixel_sprite + create_bone + add_keyframe, plus atmospheric lighting/particles if appropriate.`,
                  },
                },
              ],
            },
          };
        }
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown prompt: ${promptName}` },
        };
      }

      default:
        if (isNotification) return null;
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${req.method}` },
        };
    }
  } catch (err) {
    if (isNotification) return null;
    const message = err instanceof Error ? err.message : 'Internal MCP execution error';
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: `Error: ${message}` }],
        isError: true,
      },
    };
  }
}
