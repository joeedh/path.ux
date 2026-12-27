/** What the About section lists for one section of the showcase. */
export interface SectionInfo {
  /** The name the area switcher shows. */
  name: string;
  /** One sentence on what the section demonstrates. */
  summary: string;
  /** The documentation page that covers the feature. */
  doc: string;
}

/** Every section, in the order the About section lists them. A section adds itself on import. */
export const SECTIONS: SectionInfo[] = [];

/** Lists a section in the About section. */
export function registerSection(info: SectionInfo) {
  SECTIONS.push(info);
}
