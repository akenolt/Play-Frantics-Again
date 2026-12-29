// Draws a simple face, for devices without a camera.

import { PHOTO_SIZE } from '../relay/messages.ts';
import { makePortrait } from './portrait.ts';

/** How many different faces there are. */
export const FACES = 1000;

/** Returns the face with this number as a portrait. */
export const drawFace = (number: number): string => makePortrait((pen) => paintFace(pen, number));

function paintFace(pen: CanvasRenderingContext2D, number: number): void {
  const pick = (choices: number, step: number): number => Math.floor(number / step) % choices;
  const hue = (number * 137) % 360; // neighbours get very different colours
  const circle = (x: number, y: number, radius: number, color: string): void => {
    pen.fillStyle = color;
    pen.beginPath();
    pen.arc(x, y, radius, 0, 2 * Math.PI);
    pen.fill();
  };

  pen.fillStyle = `hsl(${hue} 65% 45%)`;
  pen.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
  const hair = `hsl(${(hue + 180) % 360} 60% 30%)`;
  if (pick(3, 1) === 0) for (const x of [70, 100, 128, 156, 186]) circle(x, 58 + Math.abs(x - 128) / 4, 24, hair); // curls
  if (pick(3, 1) === 1) for (const x of [62, 194]) circle(x, 72, 30, hair); // ears
  if (pick(3, 1) === 2) { // an antenna
    pen.fillStyle = hair;
    pen.fillRect(123, 16, 10, 50);
    circle(128, 20, 14, hair);
  }
  circle(128, 140, 88, `hsl(${(hue + 40) % 360} 80% 78%)`);
  const eye = [16, 22, 28][pick(3, 3)]!;
  for (const x of [94, 162]) {
    circle(x, 118, eye, '#fff');
    circle(x + [-6, 0, 6][pick(3, 9)]!, 120, eye / 2, '#222');
  }
  pen.strokeStyle = pen.fillStyle = '#222';
  pen.lineWidth = 9;
  pen.lineCap = 'round';
  pen.beginPath();
  if (pick(3, 27) === 0) pen.arc(128, 158, 38, 0.15 * Math.PI, 0.85 * Math.PI); // a smile
  if (pick(3, 27) === 1) pen.arc(128, 166, 28, 0, Math.PI); // an open mouth
  if (pick(3, 27) === 2) { pen.moveTo(98, 184); pen.lineTo(158, 176); }
  pen.stroke();
  if (pick(3, 27) === 1) pen.fill();
}
