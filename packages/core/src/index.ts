import { randomUUID } from 'node:crypto';

export const CORE_VERSION = '0.1.0';

export interface Board {
  id: string;
  name: string;
  createdAt: string;
}

export function createBoard(name: string): Board {
  return {
    id: randomUUID(),
    name,
    createdAt: new Date().toISOString()
  };
}
