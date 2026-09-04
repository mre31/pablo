import chalk from 'chalk';
import gradient from 'gradient-string';
import boxen from 'boxen';

const BASE_COLORS_HEX = ['#FF6B6B', '#FFA07A', '#9B51E0', '#3498DB'];
const pabloGradient = gradient(BASE_COLORS_HEX);
const cyanMagentaGradient = gradient(['#00FFFF', '#FF00FF']);

function hexToRgb(hex: string): [number, number, number] {
  const num = parseInt(hex.replace('#', ''), 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  const clamp = (val: number) => Math.round(Math.max(0, Math.min(255, val)));
  return '#' + [r, g, b].map((x) => clamp(x).toString(16).padStart(2, '0')).join('');
}

function interpolateRgb(
  c1: [number, number, number],
  c2: [number, number, number],
  factor: number
): [number, number, number] {
  return [
    c1[0] + (c2[0] - c1[0]) * factor,
    c1[1] + (c2[1] - c1[1]) * factor,
    c1[2] + (c2[2] - c1[2]) * factor,
  ];
}

const BASE_PALETTE_RGB = BASE_COLORS_HEX.map(hexToRgb);

export const ASCII_LOGO = `
  ██████╗  █████╗ ██████╗ ██╗      ██████╗ 
  ██╔══██╗██╔══██╗██╔══██╗██║     ██╔═══██╗
  ██████╔╝███████║██████╔╝██║     ██║   ██║
  ██╔═══╝ ██╔══██║██╔══██╗██║     ██║   ██║
  ██║     ██║  ██║██████╔╝███████╗╚██████╔╝
  ╚═╝     ╚═╝  ╚═╝╚═════╝ ╚══════╝ ╚═════╝ `;

export function getBannerString(): string {
  return pabloGradient.multiline(ASCII_LOGO);
}

export function getAnimatedBannerString(phase: number): string {
  const count = 6;
  const colors: string[] = [];
  const len = BASE_PALETTE_RGB.length;

  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    // Flow left-to-right: wave moves rightward as phase increases
    const pos = (((u - phase) % 1) + 1) % 1;
    const scaled = pos * len;
    const idx1 = Math.floor(scaled) % len;
    const idx2 = (idx1 + 1) % len;
    const frac = scaled - Math.floor(scaled);
    const color = interpolateRgb(BASE_PALETTE_RGB[idx1], BASE_PALETTE_RGB[idx2], frac);
    colors.push(rgbToHex(color));
  }

  return gradient(colors).multiline(ASCII_LOGO);
}

export function getTaskHeaderString(title: string, details?: string): string {
  const boxContent = `${chalk.bold.hex('#00FFFF')('MISSION:')} ${chalk.white.bold(title)}${
    details ? `\n${chalk.gray(details)}` : ''
  }`;

  return boxen(boxContent, {
    padding: 1,
    margin: { top: 1, bottom: 1 },
    borderStyle: 'round',
    borderColor: 'cyan',
    dimBorder: true,
  });
}

export function getCompactTaskHeaderString(title: string, details?: string): string {
  const boxContent = `${chalk.bold.hex('#00FFFF')('MISSION:')} ${chalk.white.bold(title)}${
    details ? `  ${chalk.gray(details.replace(/\n/g, '  •  '))}` : ''
  }`;

  return boxen(boxContent, {
    padding: { top: 0, bottom: 0, left: 1, right: 1 },
    margin: { top: 0, bottom: 0 },
    borderStyle: 'round',
    borderColor: 'cyan',
    dimBorder: true,
  });
}

export function printBanner(): void {
  console.log(getBannerString());
}

export function printTaskHeader(title: string, details?: string): void {
  console.log(getTaskHeaderString(title, details));
}

export function printSuccess(message: string): void {
  console.log(chalk.green(`[OK] ${message}`));
}

export function printInfo(message: string): void {
  console.log(chalk.blue(`[INFO] ${message}`));
}

export function printWarning(message: string): void {
  console.log(chalk.yellow(`[WARN] ${message}`));
}

export function printError(message: string): void {
  console.log(chalk.red(`[ERROR] ${message}`));
}

export function printSection(title: string): void {
  console.log(`\n${pabloGradient.multiline(`─── ${title.toUpperCase()} ───`)}\n`);
}
