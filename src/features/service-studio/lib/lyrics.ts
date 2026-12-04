import type { SongSection } from '../api/serviceStudio.api';

const HEADER = /^\[?\s*((?:verse|chorus|bridge|pre-?chorus|refrain|intro|outro|tag|ending)(?:\s*\d+)?)\s*\]?:?$/i;

/**
 * Turn pasted lyrics into sections. Blank lines separate sections; a line
 * like "Chorus", "[Verse 2]" or "Bridge:" names the section that follows.
 * The words themselves are kept exactly as pasted.
 */
export function parseLyrics(text: string): { sections: SongSection[]; arrangement: string[] } {
  const sections: SongSection[] = [];
  let verseNumber = 0;
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
    if (lines.length === 0) continue;
    let label: string;
    const header = HEADER.exec(lines[0].trim());
    if (header) {
      label = header[1].replace(/\s+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
      lines.shift();
      if (lines.length === 0) continue;
    } else {
      label = `Verse ${++verseNumber}`;
    }
    sections.push({ id: `s${sections.length + 1}`, label, text: lines.join('\n') });
  }
  return { sections, arrangement: sections.map((s) => s.id) };
}
