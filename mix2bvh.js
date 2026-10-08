#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

// Viewer frame change: BVH (x, y, z) -> SL (z, x, y). Quaternion is 120 deg around (1,1,1).
const FRAME = [0.5, 0.5, 0.5, 0.5];
const FRAME_INV = [-0.5, -0.5, -0.5, 0.5];
const HIP_Y = 42.1;
const INCH = 2.54;

const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"];

function bone(name, mix, offset, twist, children) {
  return { name, mix, offset, twist, children: children || [] };
}

function finger(side, slSide) {
  const src = side === "Left" ? "Left" : "Right";
  // Offsets are the SL skeleton positions, metres, Z-up.
  const offs = {
    Left: {
      Thumb: [[0.031, 0.026, 0.004], [0.028, 0.032, -0.001], [0.023, 0.031, -0.001]],
      Index: [[0.038, 0.097, 0.015], [0.017, 0.036, -0.006], [0.014, 0.032, -0.006]],
      Middle: [[0.013, 0.101, 0.015], [-0.001, 0.04, -0.006], [-0.001, 0.049, -0.008]],
      Ring: [[-0.01, 0.099, 0.009], [-0.013, 0.038, -0.008], [-0.013, 0.04, -0.009]],
      Pinky: [[-0.031, 0.095, 0.003], [-0.024, 0.025, -0.006], [-0.015, 0.018, -0.004]],
    },
    Right: {
      Thumb: [[0.031, -0.026, 0.004], [0.028, -0.032, -0.001], [0.023, -0.031, -0.001]],
      Index: [[0.038, -0.097, 0.015], [0.017, -0.036, -0.006], [0.014, -0.032, -0.006]],
      Middle: [[0.013, -0.101, 0.015], [-0.001, -0.04, -0.006], [-0.001, -0.049, -0.008]],
      Ring: [[-0.01, -0.099, 0.009], [-0.013, -0.038, -0.008], [-0.013, -0.04, -0.009]],
      Pinky: [[-0.031, -0.095, 0.003], [-0.024, -0.025, -0.006], [-0.015, -0.018, -0.004]],
    },
  };
  return FINGERS.map((fingerName) => {
    const chain = [1, 2, 3].map((index) => {
      const next = index < 3 ? `${src}Hand${fingerName}${index + 1}` : `${src}Hand${fingerName}4`;
      const after = index < 3 ? `${src}Hand${fingerName}${index + 2}` : null;
      const twist = fingerName === "Thumb"
        ? { mode: "bend", next, nail: src + "Hand", mid: src + "HandMiddle1", thumb: src + "HandThumb1", flip: slSide === "Left", rest: [0, 0, 1] }
        : { mode: "bend", next, after, hint: [0, 0, -1] };
      return bone(
        `mHand${fingerName}${index}${slSide}`,
        `${src}Hand${fingerName}${index}`,
        offs[slSide][fingerName][index - 1],
        twist
      );
    });
    chain[0].children = [chain[1]];
    chain[1].children = [chain[2]];
    return chain[0];
  });
}

function arm(side, slSide) {
  const y = slSide === "Left" ? 1 : -1;
  const fingers = finger(side, slSide);
  const wrist = bone("mWrist" + slSide, side + "Hand", [0, 0.205 * y, 0], { mode: "thumb", tip: side + "HandMiddle1", side: side + "HandThumb1" }, fingers);
  const pole = [side + "Arm", side + "ForeArm", side + "Hand"];
  const elbow = bone("mElbow" + slSide, side + "ForeArm", [0, 0.248 * y, 0], { mode: "bend", next: side + "Hand", pole, rest: [-1, 0, 0] }, [wrist]);
  const shoulder = bone("mShoulder" + slSide, side + "Arm", [0, 0.079 * y, 0], { mode: "bend", next: side + "ForeArm", pole, rest: [-1, 0, 0] }, [elbow]);
  return bone("mCollar" + slSide, side + "Shoulder", [-0.021, 0.085 * y, 0.165], { mode: "still" }, [shoulder]);
}

function leg(side, slSide) {
  const hipOff = slSide === "Left" ? [0.034, 0.127, -0.041] : [0.034, -0.129, -0.041];
  const kneeOff = slSide === "Left" ? [-0.001, -0.046, -0.491] : [-0.001, 0.049, -0.491];
  const ankleOff = slSide === "Left" ? [-0.029, 0.001, -0.468] : [-0.029, 0, -0.468];
  const toe = bone("mToe" + slSide, null, [0.109, 0, 0], { mode: "still" });
  const foot = bone("mFoot" + slSide, side + "ToeBase", [0.112, 0, -0.061], { mode: "bend", next: side + "Toe_End", hint: [0, 0, 1] }, [toe]);
  const ankle = bone("mAnkle" + slSide, side + "Foot", ankleOff, { mode: "bend", next: side + "ToeBase", after: side + "Toe_End", hint: [0, 0, 1] }, [foot]);
  const knee = bone("mKnee" + slSide, side + "Leg", kneeOff, { mode: "bend", next: side + "Foot", roll: 2, rest: [1, 0, 0] }, [ankle]);
  return bone("mHip" + slSide, side + "UpLeg", hipOff, { mode: "bend", next: side + "Leg", roll: 2, rest: [1, 0, 0] }, [knee]);
}

const ROOT = bone("mPelvis", "Hips", [0, 0, 0], { mode: "root" }, [
  bone("mTorso", "Spine", [0, 0, 0.084], { mode: "bend", next: "Spine1", roll: 2, rest: [1, 0, 0] }, [
    bone("mChest", "Spine2", [-0.015, 0, 0.205], { mode: "bend", next: "Neck", roll: 2, rest: [1, 0, 0] }, [
      bone("mNeck", "Neck", [-0.01, 0, 0.251], { mode: "axis", axis: 0, rest: [0, 1, 0] }, [
        bone("mHead", "Head", [0, 0, 0.076], { mode: "axis", axis: 0, rest: [0, 1, 0] }),
      ]),
      arm("Left", "Left"),
      arm("Right", "Right"),
    ]),
  ]),
  leg("Left", "Left"),
  leg("Right", "Right"),
]);

function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function len(a) { return Math.hypot(a[0], a[1], a[2]); }
function norm(a) {
  const l = len(a);
  if (l < 1e-12) return [0, 1, 0];
  return scale(a, 1 / l);
}
function toSL(v) { return [v[2], v[0], v[1]]; }

function llmul(a, b) {
  return [
    b[3] * a[0] + b[0] * a[3] + b[1] * a[2] - b[2] * a[1],
    b[3] * a[1] + b[1] * a[3] + b[2] * a[0] - b[0] * a[2],
    b[3] * a[2] + b[2] * a[3] + b[0] * a[1] - b[1] * a[0],
    b[3] * a[3] - b[0] * a[0] - b[1] * a[1] - b[2] * a[2],
  ];
}
function qconj(q) { return [-q[0], -q[1], -q[2], q[3]]; }
function qnorm(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  if (l < 1e-12) return [0, 0, 0, 1];
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
function axisAngle(axis, deg) {
  const r = (deg * Math.PI) / 180 / 2;
  const s = Math.sin(r);
  const n = norm(axis);
  return [n[0] * s, n[1] * s, n[2] * s, Math.cos(r)];
}
function rot(v, q) {
  const rw = -q[0] * v[0] - q[1] * v[1] - q[2] * v[2];
  const rx = q[3] * v[0] + q[1] * v[2] - q[2] * v[1];
  const ry = q[3] * v[1] + q[2] * v[0] - q[0] * v[2];
  const rz = q[3] * v[2] + q[0] * v[1] - q[1] * v[0];
  return [
    -rw * q[0] + rx * q[3] - ry * q[2] + rz * q[1],
    -rw * q[1] + ry * q[3] - rz * q[0] + rx * q[2],
    -rw * q[2] + rz * q[3] - rx * q[1] + ry * q[0],
  ];
}
function mayaYXZ(y, x, z) {
  const yQ = axisAngle([0, 1, 0], y);
  const xQ = axisAngle([1, 0, 0], x);
  const zQ = axisAngle([0, 0, 1], z);
  return llmul(llmul(yQ, xQ), zQ);
}
function mayaXYZ(x, y, z) {
  const xQ = axisAngle([1, 0, 0], x);
  const yQ = axisAngle([0, 1, 0], y);
  const zQ = axisAngle([0, 0, 1], z);
  return llmul(llmul(xQ, yQ), zQ);
}

function quatFromAxes(x, y, z) {
  const m00 = x[0], m01 = y[0], m02 = z[0];
  const m10 = x[1], m11 = y[1], m12 = z[1];
  const m20 = x[2], m21 = y[2], m22 = z[2];
  const trace = m00 + m11 + m22;
  let q;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  q = qnorm(q);
  const test = rot([1, 0, 0], q);
  if (dot(test, x) < 0.5) q = qconj(q);
  return q;
}

function frameOf(primary, secondary) {
  const z = norm(primary);
  let x = cross(secondary, z);
  if (len(x) < 1e-6) {
    const tmp = Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    x = cross(tmp, z);
  }
  x = norm(x);
  const y = cross(z, x);
  return [x, y, z];
}

function align(restDir, restSide, destDir, destSide) {
  const rest = frameOf(restDir, restSide);
  const dest = frameOf(destDir, destSide);
  const columns = [0, 1, 2].map((row) => {
    const rx = rest[0][row];
    const ry = rest[1][row];
    const rz = rest[2][row];
    return [
      dest[0][0] * rx + dest[1][0] * ry + dest[2][0] * rz,
      dest[0][1] * rx + dest[1][1] * ry + dest[2][1] * rz,
      dest[0][2] * rx + dest[1][2] * ry + dest[2][2] * rz,
    ];
  });
  return quatFromAxes(columns[0], columns[1], columns[2]);
}

function extractYXZ(q) {
  const Y = rot([0, 1, 0], q);
  const X = rot([1, 0, 0], q);
  const Z = rot([0, 0, 1], q);
  const cx = Math.hypot(Y[0], Y[1]);
  const x = (Math.atan2(Y[2], cx) * 180) / Math.PI;
  const z = (Math.atan2(-Y[0], Y[1]) * 180) / Math.PI;
  const y = (Math.atan2(-X[2], Z[2]) * 180) / Math.PI;
  return [y, x, z];
}

function slToBvh(q) {
  // inRot = frame * outRot * frameInv, channels ZXY, viewer calls mayaQ as YXZ.
  const spun = qnorm(llmul(llmul(FRAME, q), FRAME_INV));
  return extractYXZ(spun);
}

function mulMat(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}
function matT(m) { return [m[12], m[13], m[14]]; }
function rowToCol(m) {
  const o = new Array(16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) o[c * 4 + r] = m[r * 4 + c];
  }
  return o;
}
function matCol(m, c) { return [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]]; }

function parseDae(file) {
  const text = fs.readFileSync(file, "utf8");
  const scene = text.split("<library_visual_scenes>")[1].split("</library_visual_scenes>")[0];
  const parents = {};
  const rest = {};
  const stack = [];
  const re = /<node id="(mixamorig_[^"]+)"|<\/node>/g;
  let match;
  while ((match = re.exec(scene))) {
    if (match[1]) {
      const name = match[1].replace("mixamorig_", "");
      parents[name] = stack.length ? stack[stack.length - 1] : null;
      stack.push(name);
    } else if (stack.length) {
      stack.pop();
    }
  }

  const clips = {};
  const animRe = /<animation id="mixamorig_([^"]+)-anim"[\s\S]*?<float_array id="mixamorig_\1-Matrix-animation-input-array"[^>]*>([\s\S]*?)<\/float_array>[\s\S]*?<float_array id="mixamorig_\1-Matrix-animation-output-transform-array"[^>]*>([\s\S]*?)<\/float_array>/g;
  while ((match = animRe.exec(text))) {
    const times = match[2].trim().split(/\s+/).map(Number);
    const raw = match[3].trim().split(/\s+/).map(Number);
    const mats = [];
    for (let i = 0; i < raw.length; i += 16) mats.push(rowToCol(raw.slice(i, i + 16)));
    clips[match[1]] = { times, mats };
  }
  const matRe = /<node id="mixamorig_([^"]+)"[^>]*>\s*<matrix[^>]*>([^<]+)<\/matrix>/g;
  while ((match = matRe.exec(scene))) {
    rest[match[1]] = rowToCol(match[2].trim().split(/\s+/).map(Number));
  }
  const hips = clips.Hips;
  if (!hips) throw new Error("No Hips animation in " + file);
  const frames = hips.mats.length;
  for (const name of Object.keys(rest)) {
    if (clips[name]) continue;
    clips[name] = { times: hips.times, mats: Array.from({ length: frames }, () => rest[name]) };
  }
  return { parents, clips, times: hips.times };
}

function computeWorlds(clips, parents, frame) {
  const worlds = {};
  const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  function walk(name) {
    if (worlds[name]) return worlds[name];
    const local = clips[name].mats[frame];
    const parentName = parents[name];
    const parent = parentName && clips[parentName] ? walk(parentName) : ident;
    worlds[name] = mulMat(parent, local);
    return worlds[name];
  }
  for (const name of Object.keys(clips)) walk(name);
  return worlds;
}

function flatten(node, list) {
  list.push(node);
  for (const child of node.children) flatten(child, list);
  return list;
}

function bvhOffset(sl) {
  return [sl[1] / 0.02540005, sl[2] / 0.02540005, sl[0] / 0.02540005];
}

function writeHierarchy(node, depth, lines) {
  const pad = "  ".repeat(depth);
  const kind = depth === 0 ? "ROOT" : "JOINT";
  const off = bvhOffset(node.offset);
  lines.push(`${pad}${kind} ${node.name}`);
  lines.push(`${pad}{`);
  lines.push(`${pad}  OFFSET ${off.map((n) => n.toFixed(6)).join(" ")}`);
  if (depth === 0) {
    lines.push(`${pad}  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation`);
  } else {
    lines.push(`${pad}  CHANNELS 3 Zrotation Xrotation Yrotation`);
  }
  if (node.children.length === 0) {
    lines.push(`${pad}  End Site`);
    lines.push(`${pad}  {`);
    lines.push(`${pad}    OFFSET 0.000000 0.000000 0.000000`);
    lines.push(`${pad}  }`);
  } else {
    for (const child of node.children) writeHierarchy(child, depth + 1, lines);
  }
  lines.push(`${pad}}`);
}

function aimOf(node) {
  if (node.twist.aimRest) return node.twist.aimRest;
  if (node.children.length) return node.children[0].offset;
  return node.offset;
}

function jointPole(worlds, names) {
  const A = toSL(matT(worlds[names[0]]));
  const B = toSL(matT(worlds[names[1]]));
  const C = toSL(matT(worlds[names[2]]));
  const ac = sub(C, A);
  const t = dot(sub(B, A), ac) / (dot(ac, ac) || 1);
  return sub(B, add(A, scale(ac, t)));
}

function secondaryFor(spec, worlds, jointPos) {
  if (spec.nail && worlds[spec.nail]) {
    const hand = toSL(matT(worlds[spec.nail]));
    let n = cross(sub(toSL(matT(worlds[spec.mid])), hand), sub(toSL(matT(worlds[spec.thumb])), hand));
    if (spec.flip) n = [-n[0], -n[1], -n[2]];
    if (len(n) > 1e-4) return n;
  }
  if (spec.pole) {
    const v = jointPole(worlds, spec.pole);
    if (len(v) > 2) return v;
  }
  if (spec.roll != null) return toSL(matCol(worlds[spec.joint], spec.roll));
  if (spec.mode === "axis") return toSL(matCol(worlds[spec.joint], spec.axis));
  if (spec.mode === "thumb") return sub(toSL(matT(worlds[spec.side])), toSL(matT(worlds[spec.joint])));
  if (spec.mode === "bend" && spec.after && worlds[spec.after]) {
    const mid = toSL(matT(worlds[spec.next]));
    const pole = cross(sub(mid, jointPos), sub(toSL(matT(worlds[spec.after])), mid));
    if (len(pole) > 0.15) return pole;
  }
  return toSL(matCol(worlds[spec.joint], 0));
}

function restSecondary(node, restDir) {
  const spec = node.twist;
  if (spec.mode === "thumb") return spec.restSide;
  if (spec.rest) return spec.rest;
  if (spec.mode === "bend") {
    const pole = cross(restDir, spec.hint);
    if (len(pole) > 1e-6) return norm(pole);
  }
  return [0, 1, 0];
}

function poseFrame(node, worlds, parentQ) {
  const spec = node.twist;
  if (spec.mode === "still" || !node.mix) return [0, 0, 0, 1];
  const world = worlds[node.mix];
  if (spec.mode === "root") {
    const x = norm(toSL(matCol(world, 2)));
    const y = norm(toSL(matCol(world, 0)));
    const z = norm(toSL(matCol(world, 1)));
    return quatFromAxes(x, y, z);
  }
  const childName = spec.mode === "thumb" ? spec.tip : spec.mode === "bend" ? spec.next : childTarget(node);
  const child = worlds[childName];
  const jointPos = toSL(matT(world));
  const destDir = norm(sub(toSL(matT(child)), jointPos));
  const destLocal = rot(destDir, qconj(parentQ));
  const sideWorld = secondaryFor(Object.assign({ joint: node.mix }, spec), worlds, jointPos);
  const sideLocal = rot(sideWorld, qconj(parentQ));
  const restDir = norm(aimOf(node));
  const restSide = restSecondary(node, restDir);
  return align(restDir, restSide, destLocal, sideLocal);
}

function childTarget(node) {
  if (node.twist.mode === "axis") {
    if (node.name === "mTorso") return "Spine1";
    if (node.name === "mChest") return "Neck";
    if (node.name === "mNeck") return "Head";
    if (node.name === "mHead") return "HeadTop_End";
    if (node.name === "mCollarLeft") return "LeftArm";
    if (node.name === "mCollarRight") return "RightArm";
  }
  return node.mix;
}

function retarget(clips, parents) {
  const frames = clips.Hips.mats.length;
  const list = flatten(ROOT, []);
  for (const node of list) {
    if (node.twist.mode !== "thumb") continue;
    const middle = node.children.find((child) => child.name.includes("Middle1"));
    const thumb = node.children.find((child) => child.name.includes("Thumb1"));
    node.twist.aimRest = middle.offset;
    node.twist.restSide = thumb.offset;
  }
  const posed = [];
  for (let frame = 0; frame < frames; frame++) {
    const worlds = computeWorlds(clips, parents, frame);
    const locals = {};
    function walk(node, parentQ) {
      const q = poseFrame(node, worlds, parentQ);
      locals[node.name] = q;
      const worldQ = qnorm(llmul(q, parentQ));
      for (const child of node.children) walk(child, worldQ);
    }
    walk(ROOT, [0, 0, 0, 1]);
    posed.push({ worlds, locals });
  }
  return { list, posed };
}

function directionError(list, posed) {
  let worst = { deg: 0, name: "", frame: 0 };
  let sum = 0;
  let count = 0;
  for (let frame = 0; frame < posed.length; frame += 10) {
    const sample = posed[frame];
    function walk(node, parentQ) {
      const q = sample.locals[node.name];
      const worldQ = qnorm(llmul(q, parentQ));
      const targetName = node.twist.mode === "thumb" ? node.twist.tip : node.twist.mode === "bend" ? node.twist.next : childTarget(node);
      if (node.mix && targetName && sample.worlds[targetName] && node.twist.mode !== "root" && node.twist.mode !== "still") {
        const want = norm(sub(toSL(matT(sample.worlds[targetName])), toSL(matT(sample.worlds[node.mix]))));
        const got = norm(rot(norm(aimOf(node)), worldQ));
        const deg = (Math.acos(Math.min(1, Math.max(-1, dot(want, got)))) * 180) / Math.PI;
        sum += deg;
        count++;
        if (deg > worst.deg) worst = { deg, name: node.name, frame };
      }
      for (const child of node.children) walk(child, worldQ);
    }
    walk(ROOT, [0, 0, 0, 1]);
  }
  return { mean: count ? sum / count : 0, worst };
}

function selfCheck() {
  const got = mayaXYZ(2, 1, 3);
  const want = [0.0172174, 0.009179, 0.026020, 0.999471];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(got[i] - want[i]) > 2e-5) throw new Error("mayaQ mismatch " + got);
  }
  const x = rot([1, 0, 0], FRAME);
  const y = rot([0, 1, 0], FRAME);
  const z = rot([0, 0, 1], FRAME);
  if (len(sub(x, [0, 1, 0])) > 1e-4 || len(sub(y, [0, 0, 1])) > 1e-4 || len(sub(z, [1, 0, 0])) > 1e-4) {
    throw new Error("frame quaternion does not match the viewer axis change");
  }
  let eulerErr = 0;
  for (let i = 0; i < 40; i++) {
    const angles = [((i * 47) % 140) - 70, ((i * 19) % 120) - 60, ((i * 31) % 160) - 80];
    const q = mayaYXZ(angles[0], angles[1], angles[2]);
    const back = extractYXZ(q);
    const q2 = mayaYXZ(back[0], back[1], back[2]);
    const d = Math.abs(q[0] * q2[0] + q[1] * q2[1] + q[2] * q2[2] + q[3] * q2[3]);
    eulerErr = Math.max(eulerErr, 1 - d);
  }
  if (eulerErr > 1e-6) throw new Error("euler roundtrip drift " + eulerErr);
}

function standingCheck(list, posed) {
  const parent = {};
  (function walk(node, p) {
    parent[node.name] = p;
    for (const child of node.children) walk(child, node.name);
  })(list[0], null);
  const by = Object.fromEntries(list.map((bone) => [bone.name, bone]));
  const locals = posed[0].locals;
  const memo = {};
  function worldQ(name) {
    if (memo[name]) return memo[name];
    memo[name] = parent[name] ? qnorm(llmul(locals[name], worldQ(parent[name]))) : locals[name];
    return memo[name];
  }
  const pos = { mPelvis: [0, 0, 0] };
  function worldP(name) {
    if (pos[name]) return pos[name];
    pos[name] = add(worldP(parent[name]), rot(by[name].offset, worldQ(parent[name])));
    return pos[name];
  }
  const hip = worldP("mPelvis");
  if (worldP("mHead")[2] < hip[2] + 0.3) throw new Error("retarget put the head below the shoulders");
  if (worldP("mAnkleLeft")[2] > hip[2] - 0.5) throw new Error("retarget folded the legs up into the body");
}

function twistCheck(list, posed) {
  const parent = {};
  (function walk(node, p) {
    parent[node.name] = p;
    for (const child of node.children) walk(child, node.name);
  })(list[0], null);
  let worst = { deg: 0, name: "", frame: 0 };
  for (let frame = 0; frame < posed.length; frame += 10) {
    const sample = posed[frame];
    const memo = {};
    function worldQ(name) {
      if (memo[name]) return memo[name];
      memo[name] = parent[name] ? qnorm(llmul(sample.locals[name], worldQ(parent[name]))) : sample.locals[name];
      return memo[name];
    }
    function walk(node) {
      const wantSrc = node.twist.pole
        ? jointPole(sample.worlds, node.twist.pole)
        : node.twist.roll != null && sample.worlds[node.mix]
          ? toSL(matCol(sample.worlds[node.mix], node.twist.roll))
          : null;
      if (wantSrc && node.twist.rest && node.mix) {
        const wq = worldQ(node.name);
        const boneDir = norm(rot(norm(aimOf(node)), wq));
        const project = (v) => {
          const n = sub(v, scale(boneDir, dot(v, boneDir)));
          return len(n) < 1e-6 ? null : norm(n);
        };
        const got = project(rot(node.twist.rest, wq));
        const want = project(wantSrc);
        if (got && want) {
          const deg = (Math.acos(Math.min(1, Math.max(-1, dot(got, want)))) * 180) / Math.PI;
          if (deg > worst.deg) worst = { deg, name: node.name, frame };
        }
      }
      for (const child of node.children) walk(child);
    }
    walk(list[0]);
  }
  if (worst.deg > 8) throw new Error(`bone roll off by ${worst.deg.toFixed(1)} deg on ${worst.name} frame ${worst.frame}`);
}

function convert(input, output) {
  selfCheck();
  const { parents, clips, times } = parseDae(input);
  const { list, posed } = retarget(clips, parents);
  const err = directionError(list, posed);
  if (err.worst.deg > 8) {
    throw new Error(`bone direction off by ${err.worst.deg.toFixed(1)} deg on ${err.worst.name} frame ${err.worst.frame}`);
  }
  standingCheck(list, posed);
  twistCheck(list, posed);
  const dt = times.length > 1 ? times[1] - times[0] : 1 / 30;
  const lines = ["HIERARCHY"];
  writeHierarchy(ROOT, 0, lines);
  const frameCount = posed.length + 1;
  lines.push("MOTION");
  lines.push("Frames: " + frameCount);
  lines.push("Frame Time: " + dt.toFixed(6));
  const hip0 = matT(posed[0].worlds.Hips);
  function channels(sample, hipPos) {
    const nums = [];
    for (const node of list) {
      if (node.name === "mPelvis") nums.push(hipPos[0], hipPos[1], hipPos[2]);
      const euler = node === list[0] && sample === null ? [0, 0, 0] : slToBvh(sample.locals[node.name]);
      nums.push(euler[2], euler[1], euler[0]);
    }
    return nums.map((n) => n.toFixed(6)).join(" ");
  }
  const zeros = {};
  for (const node of list) zeros[node.name] = [0, 0, 0, 1];
  lines.push(channels({ locals: zeros }, [0, HIP_Y, 0]));
  for (const sample of posed) {
    const delta = scale(sub(matT(sample.worlds.Hips), hip0), 1 / INCH);
    lines.push(channels(sample, [delta[0], HIP_Y + delta[1], delta[2]]));
  }
  fs.writeFileSync(output, lines.join("\n") + "\n");
  return {
    frames: posed.length,
    seconds: (posed.length - 1) * dt,
    meanDeg: err.mean,
    worst: err.worst,
    joints: list.length,
  };
}

function main() {
  const input = process.argv[2];
  if (!input) {
    console.error("Usage: node mix2bvh.js <file.dae> [out.bvh]");
    process.exit(1);
  }
  const output = process.argv[3] || input.replace(/\.dae$/i, "") + ".bvh";
  const info = convert(path.resolve(input), path.resolve(output));
  console.log(
    `${path.basename(output)} ${info.joints} joints, ${info.frames} frames, ${info.seconds.toFixed(2)}s, direction error mean ${info.meanDeg.toFixed(2)} deg, worst ${info.worst.deg.toFixed(2)} deg (${info.worst.name})`
  );
}

if (require.main === module) main();
module.exports = { convert };
