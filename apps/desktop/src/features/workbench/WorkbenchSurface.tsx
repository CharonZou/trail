import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";

/**
 * Host surface that mounts a plugin-contributed workbench.
 *
 * Like a docked plugin view, the workbench body is a main-process
 * `WebContentsView` hosted by the shared `PluginViewHost`; this component
 * renders only the placeholder rect and drives open / bounds / visibility.
 * It fills the whole main area rather than docking inside the work panel.
 */
export function WorkbenchSurface({
  pluginId,
  workbenchId,
  title,
  shell = false,
}: {
  pluginId: string;
  workbenchId: string;
  title: string;
  /**
   * Whole-window takeover. A shell mode owns the entire surface — sidebar,
   * header and status bar included — so the native view covers the window
   * client area instead of only the main pane rect.
   */
  shell?: boolean;
}) {
  const { t } = useTranslation();
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const boundsFrameRef = useRef(0);

  const reportBounds = useCallback(() => {
    if (boundsFrameRef.current) return;
    boundsFrameRef.current = requestAnimationFrame(() => {
      boundsFrameRef.current = 0;
      const surface = surfaceRef.current;
      if (!surface || failed) return;
      if (shell) {
        void api.pluginViewSetBounds({
          x: 0,
          y: 0,
          width: window.innerWidth,
          height: window.innerHeight,
        });
        return;
      }
      const rect = surface.getBoundingClientRect();
      void api.pluginViewSetBounds({
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      });
    });
  }, [failed, shell]);

  useLayoutEffect(() => {
    reportBounds();
  });

  // Open the workbench, and re-open it if the plugin reloads underneath us.
  useEffect(() => {
    let current = true;
    const open = () => {
      void api.pluginWorkbenchOpen(pluginId, workbenchId).then(
        () => {
          if (current) setFailed(false);
        },
        () => {
          if (current) setFailed(true);
        },
      );
    };
    open();
    const off = api.onPluginChanged((event) => {
      if (event?.pluginId && event.pluginId !== pluginId) return;
      open();
    });
    return () => {
      current = false;
      off();
    };
  }, [pluginId, workbenchId]);

  useEffect(() => {
    if (failed) return;
    void api.pluginViewSetVisible(pluginId, workbenchId, true);
    return () => {
      void api.pluginViewSetVisible(pluginId, workbenchId, false);
    };
  }, [pluginId, workbenchId, failed]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || failed) return;
    const observer = new ResizeObserver(reportBounds);
    observer.observe(surface);
    window.addEventListener("resize", reportBounds);
    reportBounds();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", reportBounds);
      cancelAnimationFrame(boundsFrameRef.current);
      boundsFrameRef.current = 0;
    };
  }, [failed, reportBounds]);

  if (failed) {
    return (
      <div className="workbench-surface">
        <div className="workbench-surface-empty">
          {t("workbench.failed", { title })}
        </div>
      </div>
    );
  }

  return (
    <div className="workbench-surface">
      <div ref={surfaceRef} className="workbench-surface-view" />
    </div>
  );
}
