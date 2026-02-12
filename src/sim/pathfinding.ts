import EasyStar from "easystarjs";
import type { Point, RoomDefinition } from "./types";

interface Cell {
  x: number;
  y: number;
}

export class GridPathfinder {
  private readonly columns: number;
  private readonly rows: number;
  private readonly grid: number[][];

  constructor(
    worldWidth: number,
    worldHeight: number,
    private readonly cellSize: number,
    rooms: RoomDefinition[],
  ) {
    this.columns = Math.ceil(worldWidth / cellSize);
    this.rows = Math.ceil(worldHeight / cellSize);
    this.grid = this.buildGrid(rooms);
  }

  async findPath(start: Point, end: Point): Promise<Point[]> {
    const startCell = this.findNearestWalkable(this.toCell(start));
    const endCell = this.findNearestWalkable(this.toCell(end));
    if (!startCell || !endCell) {
      return [end];
    }
    if (startCell.x === endCell.x && startCell.y === endCell.y) {
      return [end];
    }

    const easystar = new EasyStar.js();
    easystar.setGrid(this.grid);
    easystar.setAcceptableTiles([0]);
    easystar.enableDiagonals();
    easystar.disableCornerCutting();
    easystar.setIterationsPerCalculation(this.columns * this.rows);

    return new Promise((resolve) => {
      let settled = false;
      easystar.findPath(startCell.x, startCell.y, endCell.x, endCell.y, (path) => {
        settled = true;
        if (!path || path.length === 0) {
          resolve([end]);
          return;
        }
        const waypoints = path.slice(1).map((cell) => this.toWorld(cell.x, cell.y));
        waypoints.push(end);
        resolve(waypoints);
      });

      // Easystar uses queued calculations; tick several times and fallback safely.
      for (let i = 0; i < 8 && !settled; i += 1) {
        easystar.calculate();
      }
      if (!settled) {
        resolve([end]);
      }
    });
  }

  private buildGrid(rooms: RoomDefinition[]): number[][] {
    const grid = Array.from({ length: this.rows }, () => Array.from({ length: this.columns }, () => 1));
    for (let y = 0; y < this.rows; y += 1) {
      for (let x = 0; x < this.columns; x += 1) {
        const worldPoint = this.toWorld(x, y);
        const walkable = rooms.some(
          (room) =>
            worldPoint.x >= room.x &&
            worldPoint.x <= room.x + room.w &&
            worldPoint.y >= room.y &&
            worldPoint.y <= room.y + room.h,
        );
        grid[y][x] = walkable ? 0 : 1;
      }
    }
    return grid;
  }

  private toCell(point: Point): Cell {
    return {
      x: Math.max(0, Math.min(this.columns - 1, Math.floor(point.x / this.cellSize))),
      y: Math.max(0, Math.min(this.rows - 1, Math.floor(point.y / this.cellSize))),
    };
  }

  private toWorld(cellX: number, cellY: number): Point {
    return {
      x: cellX * this.cellSize + this.cellSize / 2,
      y: cellY * this.cellSize + this.cellSize / 2,
    };
  }

  private isWalkable(cell: Cell): boolean {
    return cell.x >= 0 && cell.x < this.columns && cell.y >= 0 && cell.y < this.rows && this.grid[cell.y][cell.x] === 0;
  }

  private findNearestWalkable(origin: Cell): Cell | null {
    if (this.isWalkable(origin)) {
      return origin;
    }
    for (let radius = 1; radius < 8; radius += 1) {
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const next = { x: origin.x + dx, y: origin.y + dy };
          if (this.isWalkable(next)) {
            return next;
          }
        }
      }
    }
    return null;
  }
}
