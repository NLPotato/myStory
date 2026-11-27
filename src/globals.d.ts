// React is loaded as a UMD global from cdnjs (see template.html).
import type * as ReactNS from "react";
declare global {
  const React: typeof ReactNS;
}
