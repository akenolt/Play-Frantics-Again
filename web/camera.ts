// Takes a photo of the player, like the app: the page shows what the front camera sees, and one tap keeps it.

import { PHOTO_SIZE } from '../relay/messages.ts';
import { makePortrait } from './portrait.ts';

/** How long the picture may take after the player has allowed the camera. */
const PATIENCE = 5000; // milliseconds
/** Living rooms can be dark. If a face has less light than this on average, the photo gets brighter. 1 would be white. */
const BRIGHT_ENOUGH = 0.25;
/** Light comes with noise. The app stops here too. */
const MOST_LIGHT = 3.5; // times

export interface CameraEvents {
  /** The page has to look again at `isOpen`, `isOn` and `isMissing`. */
  onChange(): void;
  /** There may be a camera, but the page can't use it, now or later. */
  onRefusal(): void;
}

interface Session {
  stream: MediaStream | null;
  isOn: boolean;
}

export class Camera {
  readonly #events: CameraEvents;
  #session: Session | null = null;
  #video: HTMLVideoElement | null = null;
  #hasRefused = false;
  #isMissing = false;

  constructor(events: CameraEvents) {
    this.#events = events;
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden || !this.#session?.stream) return;
      this.close();
      events.onChange();
    });
    void this.#look();
  }

  /** The browser says that this device has no camera. If it says nothing, there may be one. */
  get isMissing(): boolean { return this.#isMissing; }
  /** Browsers only offer the camera to pages with HTTPS. Without it, the phone's own camera app can still take the photo. */
  get isAvailable(): boolean { return !this.#hasRefused && Boolean(navigator.mediaDevices); }
  get isOpen(): boolean { return this.#session !== null; }
  /** The player can see the picture. */
  get isOn(): boolean { return this.#session?.isOn ?? false; }

  /** The browser asks the player first. */
  async open(): Promise<void> {
    this.close();
    const session: Session = { stream: null, isOn: false };
    this.#session = session;
    try {
      session.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      if (this.#session !== session) return stop(session); // the player didn't want to wait
      this.#events.onChange();
      setTimeout(() => { if (!session.isOn) this.#refuse(session); }, PATIENCE);
    } catch (error) {
      if ((error as Error).name === 'NotFoundError') this.#miss();
      else this.#refuse(session);
    }
  }

  /** Shows the live picture in this element. The page calls this whenever something has changed. */
  show(video: HTMLVideoElement | null): void {
    const session = this.#session;
    this.#video = video;
    if (!video || !session?.stream || video.srcObject === session.stream) return;
    video.muted = true; // iPhones only start silent videos by themselves, and the attribute doesn't count for new elements
    video.srcObject = session.stream;
    video.onplaying = () => {
      session.isOn = true;
      this.#events.onChange();
    };
    video.play().catch(() => {}); // see PATIENCE
  }

  /** Keeps what the camera sees right now, and switches it off. */
  take(): string {
    const photo = cutOut(this.#video!, this.#video!.videoWidth, this.#video!.videoHeight);
    this.close();
    return photo;
  }

  close(): void {
    if (this.#session) stop(this.#session);
    this.#session = null;
  }

  /** Even before the player has allowed anything, browsers say if there's a camera. They only don't say which one. */
  async #look(): Promise<void> {
    try {
      const devices = await navigator.mediaDevices?.enumerateDevices();
      if (devices?.every(({ kind }) => kind !== 'videoinput')) this.#miss();
    } catch { /* then `open` finds out */ }
  }

  #miss(): void {
    this.close();
    this.#isMissing = true;
    this.#events.onChange();
  }

  #refuse(session: Session): void {
    if (this.#session !== session) return;
    this.close();
    this.#hasRefused = true;
    this.#events.onRefusal();
  }
}

/** Reads a photo from the phone's own camera app. This fails if the file isn't a picture. */
export async function readPhoto(file: Blob): Promise<string> {
  const picture = await createImageBitmap(file);
  try {
    return cutOut(picture, picture.width, picture.height);
  } finally {
    picture.close();
  }
}

/** Makes a portrait from the square in the middle. */
function cutOut(source: CanvasImageSource, width: number, height: number): string {
  const side = Math.min(width, height);
  return makePortrait((pen) => {
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(source, (width - side) / 2, (height - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
    const image = pen.getImageData(0, 0, PHOTO_SIZE, PHOTO_SIZE);
    brighten(image.data);
    pen.putImageData(image, 0, 0);
  });
}

/** Makes a dark photo brighter. Each pixel has four values: red, green, blue, and how solid it is. The last one is at its maximum anyway. */
export function brighten(pixels: Uint8ClampedArray): void {
  const [start, end] = [PHOTO_SIZE / 4, PHOTO_SIZE * 3 / 4]; // the face is in the middle, and the wall behind it doesn't count
  let sum = 0;
  for (let y = start; y < end; y++) {
    for (let x = start; x < end; x++) {
      const i = 4 * (y * PHOTO_SIZE + x);
      sum += 0.3 * pixels[i]! + 0.59 * pixels[i + 1]! + 0.11 * pixels[i + 2]!; // eyes see green best
    }
  }
  const brightness = sum / (end - start) ** 2 / 255;
  if (brightness >= BRIGHT_ENOUGH) return;
  const factor = Math.min(MOST_LIGHT, BRIGHT_ENOUGH / brightness);
  for (let i = 0; i < pixels.length; i++) pixels[i]! *= factor;
}

function stop({ stream }: Session): void {
  for (const track of stream?.getTracks() ?? []) track.stop();
}
