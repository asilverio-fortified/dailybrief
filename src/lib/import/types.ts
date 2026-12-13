import type { CcliInfo, Presentation } from '../../types';

export interface ImportedSlide {
  text: string;
  notes?: string;
  enabled?: boolean;
}

export interface ImportedGroup {
  /** Identifier used by arrangements in the source file. */
  key?: string;
  name: string;
  /** CSS colour from the source, when it has one. */
  color?: string;
  slides: ImportedSlide[];
}

export interface ImportedArrangement {
  name: string;
  groupKeys: string[];
  selected?: boolean;
}

/** A presentation as read from another program's file, before it gets our styling. */
export interface ImportedPresentation {
  title: string;
  category: Presentation['category'];
  groups: ImportedGroup[];
  arrangements?: ImportedArrangement[];
  ccli?: CcliInfo;
}

export interface ImportedPlaylist {
  name: string;
  items: ({ header: string } | { presentation: string; arrangement?: string })[];
}

export class ImportError extends Error {}
