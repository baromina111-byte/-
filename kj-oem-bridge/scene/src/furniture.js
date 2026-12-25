// 화면에 놓이는 물체들: 서랍, 이름표, 벽, 견본, 단면. 서랍이 움직이면 place 가 자리를 다시 적는다.
import { Color, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { FAR, drawerShape, frameShape, labelHeight, labelShape, lidShape, sectionShape, wallShape } from './cabinet.js';
import { fillDrawers } from './contents.js';
import * as goods from './goods.js';
import { mix, ramp, random } from './kit.js';
import { DEPTH, GAP, WALL_END } from './layout.js';

const Z = 14;        // 4x4 행렬에서 z 이동이 적힌 자리
const DEEP = .7;     // 벽 속으로 이만큼 들어간 물건은 어두워 보이지 않으므로 그리지 않는다
const SHUT = .04;    // 이보다 덜 열린 서랍은 속이 보이지 않는다
const ABOVE = { landscape: 7, portrait: 13 }; // 서랍장 위로 이어지는 벽의 높이
const SKIN = .034;   // 단면에서 앞판 윗면 위로 남는 두께. 칸을 덮은 가로널이 이 사이에 있다
const UP = new Vector3(0, 1, 0), WHOLE = new Vector3(1, 1, 1);

/** 이 줄을 자르는 높이. 앞판 윗면이 함께 잘리지 않을 만큼만 위다 */
const cutLevel = row => row.y1 - GAP / 2 + .006;

/** 종류가 같은 물건을 한 번에 그린다. 보이는 것만 앞으로 모은다 */
class Shelf {
  constructor(shape, material, items, cells) {
    const matrix = new Matrix4(), at = new Vector3(), turn = new Quaternion(), size = new Vector3(), tint = new Color();
    this.count = items.length;
    this.drawer = Int16Array.from(items, item => item.drawer);
    this.row = Int16Array.from(items, item => cells[item.drawer].row);
    this.depth = Float32Array.from(items, item => item.z);
    this.matrices = new Float32Array(items.length * 16);
    this.tints = new Float32Array(items.length * 3);
    this.mesh = new InstancedMesh(shape, material, items.length);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(items.length * 3), 3);
    items.forEach((item, i) => {
      const cell = cells[item.drawer];
      at.set(cell.x + item.x, cell.y + item.y, 0);
      turn.setFromAxisAngle(UP, item.turn);
      matrix.compose(at, turn, size.setScalar(item.scale)).toArray(this.matrices, i * 16);
      tint.set(item.tint).toArray(this.tints, i * 3);
    });
  }

  place(pull, openRow) {
    const matrices = this.mesh.instanceMatrix.array, tints = this.mesh.instanceColor.array;
    let shown = 0;
    for (let i = 0; i < this.count; i++) {
      const out = pull[this.drawer[i]], z = out + this.depth[i];
      const shut = Math.abs(out) < SHUT, deep = z < -DEEP && z > DEEP - DEPTH;
      if (this.row[i] !== openRow && (shut || deep)) continue;
      for (let k = 0; k < 16; k++) matrices[shown * 16 + k] = this.matrices[i * 16 + k];
      matrices[shown * 16 + Z] = z;
      for (let k = 0; k < 3; k++) tints[shown * 3 + k] = this.tints[i * 3 + k];
      shown++;
    }
    this.mesh.count = shown;
    this.mesh.visible = shown > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

export class Furniture {
  /** chosen: 저쪽에서 열리는 서랍의 순번(Set). 그 서랍에는 일본어 라벨이 붙는 한 벌이 들어간다 */
  constructor(scene, paint, data, layout, chosen) {
    this.scene = scene;
    this.paint = paint;
    this.layout = layout;
    this.meshes = [];
    this.top = layout.height + ABOVE[layout.portrait ? 'portrait' : 'landscape'];
    paint.setRows(layout.rows);
    this.add(new Mesh(wallShape(layout, this.top), paint.materials.wall));
    this.addFrame();
    this.addDrawers();
    this.addLabels();
    this.addGoods(data, chosen);
    this.addSections();
  }

  add(mesh, { shadow = true } = {}) {
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  /** 칸막이와 테. 하나뿐이지만 서랍과 같은 방식으로 그려야 나무 재질의 셰이더가 하나로 끝난다 */
  addFrame() {
    const frame = this.add(new InstancedMesh(frameShape(this.layout), this.paint.materials.wood, 1));
    frame.setMatrixAt(0, new Matrix4());
    frame.setColorAt(0, new Color(1, 1, 1));
  }

  /** 서랍: 크기가 같은 것끼리 한 번에 그린다. 나무 색은 서랍마다 조금씩 다르다 */
  addDrawers() {
    const { cells, topRow } = this.layout;
    const matrix = new Matrix4(), tone = new Color(), next = random(17);
    this.drawers = Object.keys(topRow).map(group => {
      const ids = cells.flatMap((cell, i) => (cell.group === group ? [i] : []));
      const { w, h } = cells[ids[0]];
      const mesh = this.add(new InstancedMesh(drawerShape(group, w, h), this.paint.materials.wood, ids.length));
      ids.forEach((id, i) => {
        const light = .955 + next() * .06, warm = (next() - .5) * .03;
        mesh.setMatrixAt(i, matrix.makeTranslation(cells[id].x, cells[id].y, 0));
        mesh.setColorAt(i, tone.setRGB(light + warm, light, light - warm));
      });
      return { mesh, ids };
    });
  }

  /** 이름표: 앞판과 뒤판에 한 장씩 */
  addLabels() {
    const { cells } = this.layout, { materials, sheet } = this.paint;
    const count = cells.length, shape = labelShape(), cards = new Float32Array(count * 8);
    const matrix = new Matrix4(), at = new Vector3(), turned = new Quaternion().setFromAxisAngle(UP, Math.PI);
    this.labels = this.add(new InstancedMesh(shape, materials.label, count * 2), { shadow: false });
    cells.forEach(({ x, y, h }, i) => {
      at.set(x, y + labelHeight(h), 0);
      this.labels.setMatrixAt(i, matrix.makeTranslation(at));
      this.labels.setMatrixAt(count + i, matrix.compose(at, turned, WHOLE));
      cards.set(sheet.cellOf(i), i * 4);
      cards.set(sheet.cellOf(i), (count + i) * 4);
    });
    shape.setAttribute('aCell', new InstancedBufferAttribute(cards, 4));
  }

  addGoods(data, chosen) {
    const { samples, parcels } = fillDrawers(data, this.layout, chosen), { materials } = this.paint;
    this.shelves = [];
    const addShelves = (contents, material) => {
      for (const [kind, items] of contents) {
        const shelf = new Shelf(goods[kind](), material, items, this.layout.cells);
        this.add(shelf.mesh);
        this.shelves.push(shelf);
      }
    };
    addShelves(samples, materials.goods);
    addShelves(parcels, materials.parcel);
  }

  /** 단면: 줄마다 먹색 판 하나, 그리고 잘려 내려오는 벽의 윗면 */
  addSections() {
    const { materials } = this.paint;
    this.sections = this.layout.rows.map(row => {
      const mesh = this.add(new Mesh(sectionShape(row), materials.section), { shadow: false });
      mesh.position.y = cutLevel(row) + SKIN;
      mesh.visible = false;
      return mesh;
    });
    this.lid = this.add(new Mesh(lidShape(this.layout.width), materials.lid), { shadow: false });
    this.lid.visible = false;
  }

  /** 서랍이 나온 길이(pull)대로 모든 물체를 옮긴다. openRow 는 단면으로 열린 줄이다 */
  place(pull, openRow) {
    const { cells } = this.layout, count = cells.length;
    const levels = this.paint.uniforms.uPull.value, tags = this.labels.instanceMatrix.array;
    for (const { mesh, ids } of this.drawers) {
      for (let i = 0; i < ids.length; i++) mesh.instanceMatrix.array[i * 16 + Z] = pull[ids[i]];
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (let i = 0; i < count; i++) {
      levels[cells[i].slot] = pull[i];
      tags[i * 16 + Z] = pull[i] + .004;
      tags[(count + i) * 16 + Z] = pull[i] - DEPTH - .004;
    }
    this.labels.instanceMatrix.needsUpdate = true;
    for (const shelf of this.shelves) shelf.place(pull, openRow);
  }

  /**
   * 벽을 위에서부터 이 칸(cell)의 윗선까지 자른다. amount 0 은 온전한 벽, 1 은 다 잘린 단면. 자르는 면이 바뀌었으면 true.
   * 앞의 절반은 자르는 면이 내려오고, 나머지 절반은 살짝 기울었던 면이 누우면서 덮개가 오른쪽 끝부터 걷힌다.
   */
  cut(cell, amount) {
    if (amount === this.cutAmount && cell === this.cutCell) return false;
    this.cutAmount = amount;
    this.cutCell = cell;
    const descend = Math.min(1, amount * 2), unroll = Math.max(0, amount * 2 - 1), landed = descend === 1;
    this.paint.uniforms.uOpenTop.value = ramp(amount, .4, 1);
    this.lid.visible = amount > 0 && amount < 1;
    for (let i = 0; i < this.sections.length; i++) this.sections[i].visible = landed && i === cell.row;
    this.paint.setWhole();
    if (amount === 0) return true;

    const { width, rows, portrait } = this.layout, row = rows[cell.row];
    const start = Math.min(row.x1, cell.x + 3.2); // 덮개가 걷히기 시작하는 곳
    const cleared = mix(.6, start - row.x0 + 6, unroll);
    const slope = amount < 1 ? SKIN / cleared * descend ** 3 : 0;
    const level = mix(this.top, cutLevel(row), descend);
    this.paint.setCut(slope, level + slope * start);
    if (portrait) this.paint.setEnd(mix(FAR, WALL_END, ramp(amount, .1, .8)));

    const edge = landed ? start - cleared : width + FAR;
    this.lid.position.set(edge, level + slope * (start - edge), 0);
    this.lid.rotation.z = -Math.atan(slope);
    return true;
  }

  showAll() {
    for (const mesh of this.meshes) mesh.visible = true;
  }

  dispose() {
    for (const mesh of this.meshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      if (mesh.isInstancedMesh) mesh.dispose();
    }
  }
}
