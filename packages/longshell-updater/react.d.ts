import type { ReactElement, ReactNode } from "react";

import type {
  Updater,
  UpdateStatus,
  UpdateStore,
  UpdateWording,
} from "./index.js";

/** What the pane shows before the plugin has answered. */
export const UNREAD_UPDATE_STATUS: Readonly<UpdateStatus>;

/** The parts of the pane an app may draw with classes of its own. */
export interface UpdatePaneClasses {
  /** Update, and Restart to update. */
  primary?: string;
  /** Check now, and Try again. */
  secondary?: string;
  /** Open the download page. */
  quiet?: string;
  /** Full release notes. */
  quietSmall?: string;
  /** The line under the version. */
  subhead?: string;
  /** The row with the checkbox and its label. */
  toggle?: string;
  /** Text that is read out and not drawn. */
  hidden?: string;
}

export interface UpdateNotes {
  /** The release notes, as the update server sent them. */
  notes: string;
  version: string;
  /** The class the element that scrolls must carry. */
  className: string;
  /** The name of the region, for a screen reader. */
  label: string;
}

export interface UpdatePaneProps {
  /** The calls to the plugin, from `createUpdater`. */
  updater: Updater;
  /** The plugin's last answer. */
  status: UpdateStatus;
  /** Told each new answer. */
  onStatus: (status: UpdateStatus) => void;
  /** Where the app stores the person's choice and the last success. */
  store: UpdateStore;
  /** Every string the pane shows. English by default. */
  wording?: UpdateWording;
  classes?: UpdatePaneClasses;
  /**
   * Draws the release notes. It must return one element that carries
   * `className`, is a region named `label`, and can take focus. By default
   * the notes are shown as the text they are.
   */
  renderNotes?: (notes: UpdateNotes) => ReactNode;
  /**
   * How many saves the app has running. While it is not zero the pane holds
   * Restart to update and says why. The plugin refuses the restart whatever
   * this says.
   */
  savesRunning?: number;
  /**
   * The sentence of an error the app wrote for a person, or undefined for
   * any other error. Used when a page would not open.
   */
  ownSentence?: (error: unknown) => string | undefined;
  /**
   * Called when the time of the next automatic check may have changed: a
   * person turned automatic checks on or off, or pressed Check now. Pass the
   * schedule's `reschedule`.
   */
  onScheduleChange?: () => void;
}

/** The update pane. */
export function UpdatePane(props: UpdatePaneProps): ReactElement;
