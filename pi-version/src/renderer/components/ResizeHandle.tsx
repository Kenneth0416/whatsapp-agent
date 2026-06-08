import { useCallback, useRef } from "react";

export function ResizeHandle() {
  const dragging = useRef(false);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!dragging.current) return;
      const ratio = moveEvent.clientX / window.innerWidth;
      window.electronAPI.setSplitRatio(ratio);
    };

    const onMouseUp = () => {
      dragging.current = false;
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  }, []);

  return <div className="resize-handle" onMouseDown={onMouseDown} />;
}
