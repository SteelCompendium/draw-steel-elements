// The Node built-ins the e2e layer uses, imported in this one file and re-exported.
// The e2e driver and specs run in Node (wdio workers), never inside Obsidian, so they need them; Obsidian's review
// reports every such import ("Node.js APIs are not available on mobile"), and keeping them here means it reports
// this file only. A new built-in goes here, not into a driver or spec file.
import { spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export { crypto, fs, os, path, spawnSync };
