// Keeps this computer awake while somebody plays. During a party, nobody touches the relay's laptop, and then it could fall asleep in the
// middle of a game. This only asks the system. It changes no settings, and a laptop still falls asleep if somebody closes the lid.

import { type ChildProcessWithoutNullStreams, spawn, type SpawnOptionsWithoutStdio } from 'node:child_process';

/** After this long without a tap on any phone, the computer may fall asleep again. A forgotten relay shouldn't empty the battery. */
const BREAK = 3_600_000; // milliseconds

/**
 * The number means "from now on, the system and the screen", and it counts until PowerShell ends. For the system alone, newer laptops only
 * listen for a few minutes when they run on battery. Windows answers with what has counted so far, or with 0 if it refuses. So the second
 * answer, which PowerShell prints, shows what the first call has done. PowerShell then waits for input, and that ends together with the relay.
 */
const ASK_WINDOWS = `
  $ErrorActionPreference = 'Stop'
  $power = Add-Type -PassThru -Namespace Relay -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint state);'
  if ($power::SetThreadExecutionState([uint32]0x80000003L) -eq 0) { throw 'Windows refuses' }
  $power::SetThreadExecutionState([uint32]0x80000003L)
  [void][Console]::In.ReadLine()`;

interface Helper { readonly command: string; readonly options: readonly string[]; readonly settings: SpawnOptionsWithoutStdio }
/**
 * Programs that come with the system. Each one keeps the computer awake until it ends, and it ends together with the relay. Ctrl+C is only
 * meant for the relay, so the settings keep it away from them.
 */
const HELPERS: Partial<Record<NodeJS.Platform, Helper>> = {
  darwin: { command: '/usr/bin/caffeinate', options: ['-d', '-i', '-w', String(process.pid)], settings: { detached: true } }, // the screen, the system, and until when
  win32: {
    command: `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
    options: ['-NoProfile', '-NonInteractive', '-Command', ASK_WINDOWS],
    settings: { windowsHide: true },
  },
};

export interface StayAwakeOptions {
  readonly log: (text: string) => void;
  // For the tests:
  readonly platform?: NodeJS.Platform;
  readonly start?: typeof spawn;
}

export class StayAwake {
  readonly #log: (text: string) => void;
  readonly #helper: Helper | undefined;
  readonly #start: typeof spawn;
  #running: ChildProcessWithoutNullStreams | null = null;
  #isBroken = false;

  constructor({ log, platform = process.platform, start = spawn }: StayAwakeOptions) {
    this.#log = log;
    this.#helper = HELPERS[platform];
    this.#start = start;
  }

  /** False on Linux, for example. There, the host has to switch the sleep mode off. */
  get isPossible(): boolean {
    return this.#helper !== undefined;
  }

  /** Call this about every second. `used` is when somebody last touched a phone. */
  tick(used: number, now: number): void {
    const isNeeded = now - used < BREAK;
    if (isNeeded && !this.#running && !this.#isBroken) this.#ask();
    if (isNeeded || !this.#running) return;
    this.stop();
    this.#log('Nobody has touched a phone for an hour, so this computer may fall asleep now.');
  }

  stop(): void {
    const running = this.#running;
    this.#running = null;
    running?.kill();
  }

  #ask(): void {
    if (!this.#helper) return;
    const { command, options, settings } = this.#helper;
    const running = this.#start(command, options, settings);
    this.#running = running;
    let trouble = '';
    running.stderr.setEncoding('utf8').on('data', (text: string) => { trouble += text; });
    const giveUp = (reason: string): void => {
      if (this.#running !== running) return; // we have stopped it ourselves
      this.#running = null;
      this.#isBroken = true;
      this.#log(`I can't keep this computer awake: ${reason.slice(0, 200)}. Switch its sleep mode off while you play.`);
    };
    running.on('error', ({ message }) => giveUp(message));
    running.on('close', (code) => giveUp(trouble.trim().split(/\r?\n/)[0] || `the helper has ended with code ${code}`));
  }
}
