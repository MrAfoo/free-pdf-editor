import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { EditorToolbar, defaultToolSettings } from "@/components/editor/toolbar";

describe("EditorToolbar Component", () => {
  it("renders with role toolbar and tool buttons", () => {
    const handleSelectTool = vi.fn();

    render(
      <EditorToolbar
        activeTool="select"
        onSelectTool={handleSelectTool}
        zoom={1.0}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onFitToWidth={vi.fn()}
        isDocumentLoaded={true}
      />
    );

    const toolbar = screen.getByRole("toolbar", { name: "Editor Tools Toolbar" });
    expect(toolbar).toBeDefined();

    const selectBtn = screen.getByRole("button", { name: "Select" });
    expect(selectBtn.getAttribute("aria-pressed")).toBe("true");

    const textBtn = screen.getByRole("button", { name: "Text Overlay" });
    expect(textBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(textBtn);
    expect(handleSelectTool).toHaveBeenCalledWith("text");
  });

  it("handles zoom controls and displays current zoom percentage", () => {
    const handleZoomIn = vi.fn();
    const handleZoomOut = vi.fn();
    const handleFit = vi.fn();

    render(
      <EditorToolbar
        activeTool="select"
        onSelectTool={vi.fn()}
        zoom={1.5}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onFitToWidth={handleFit}
        isDocumentLoaded={true}
      />
    );

    expect(screen.getAllByText("150%")).toBeDefined();

    const zoomInBtn = screen.getAllByRole("button", { name: "Zoom In" })[0];
    fireEvent.click(zoomInBtn);
    expect(handleZoomIn).toHaveBeenCalledTimes(1);

    const zoomOutBtn = screen.getAllByRole("button", { name: "Zoom Out" })[0];
    fireEvent.click(zoomOutBtn);
    expect(handleZoomOut).toHaveBeenCalledTimes(1);

    const fitBtn = screen.getAllByRole("button", { name: "Reset Zoom" })[0];
    fireEvent.click(fitBtn);
    expect(handleFit).toHaveBeenCalledTimes(1);
  });

  it("displays contextual property strip when text tool is active", () => {
    const handleUpdateSettings = vi.fn();

    render(
      <EditorToolbar
        activeTool="text"
        onSelectTool={vi.fn()}
        toolSettings={defaultToolSettings}
        onUpdateToolSettings={handleUpdateSettings}
        zoom={1.0}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onFitToWidth={vi.fn()}
        isDocumentLoaded={true}
      />
    );

    expect(screen.getByText("Text Properties:")).toBeDefined();

    // Color buttons
    const redBtn = screen.getByTitle("Red");
    fireEvent.click(redBtn);
    expect(handleUpdateSettings).toHaveBeenCalledWith({ textColor: "#dc2626" });
  });

  it("displays contextual property strip when draw tool is active", () => {
    const handleUpdateSettings = vi.fn();

    render(
      <EditorToolbar
        activeTool="draw"
        onSelectTool={vi.fn()}
        toolSettings={defaultToolSettings}
        onUpdateToolSettings={handleUpdateSettings}
        zoom={1.0}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onFitToWidth={vi.fn()}
        isDocumentLoaded={true}
      />
    );

    expect(screen.getByText("Pen Properties:")).toBeDefined();
    expect(screen.getByText("Thickness:")).toBeDefined();
    const white = screen.getByRole("button", { name: "White" });
    expect(white.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(white);
    expect(handleUpdateSettings).toHaveBeenCalledWith({ strokeColor: "#ffffff" });
  });

  it("displays contextual property strip when highlight tool is active", () => {
    const handleUpdateSettings = vi.fn();

    render(
      <EditorToolbar
        activeTool="highlight"
        onSelectTool={vi.fn()}
        toolSettings={defaultToolSettings}
        onUpdateToolSettings={handleUpdateSettings}
        zoom={1.0}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onFitToWidth={vi.fn()}
        isDocumentLoaded={true}
      />
    );

    expect(screen.getByText("Highlight Properties:")).toBeDefined();
    expect(screen.getByText("Opacity:")).toBeDefined();
  });
});

