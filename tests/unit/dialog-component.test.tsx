import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogCloseButton,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

describe("Dialog Component", () => {
  it("renders when open is true with accessible dialog roles and labels", () => {
    const handleOpenChange = vi.fn();

    render(
      <Dialog open={true} onOpenChange={handleOpenChange}>
        <DialogCloseButton onClose={() => handleOpenChange(false)} />
        <DialogHeader>
          <DialogTitle>Unsaved Changes</DialogTitle>
          <DialogDescription>
            You have unsaved changes. Discarding will close your file.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive">Discard</Button>
        </DialogFooter>
      </Dialog>
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeDefined();
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    expect(screen.getByText("Unsaved Changes")).toBeDefined();
    expect(
      screen.getByText("You have unsaved changes. Discarding will close your file.")
    ).toBeDefined();
  });

  it("does not render contents when open is false", () => {
    render(
      <Dialog open={false} onOpenChange={vi.fn()}>
        <DialogHeader>
          <DialogTitle>Hidden Modal</DialogTitle>
        </DialogHeader>
      </Dialog>
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Hidden Modal")).toBeNull();
  });

  it("triggers onOpenChange(false) when close button is clicked", () => {
    const handleOpenChange = vi.fn();

    render(
      <Dialog open={true} onOpenChange={handleOpenChange}>
        <DialogCloseButton onClose={() => handleOpenChange(false)} />
        <DialogHeader>
          <DialogTitle>Confirm Action</DialogTitle>
        </DialogHeader>
      </Dialog>
    );

    const closeBtn = screen.getByRole("button", { name: "Close dialog" });
    fireEvent.click(closeBtn);
    expect(handleOpenChange).toHaveBeenCalledWith(false);
  });

  it("triggers onOpenChange(false) when Escape key is pressed", () => {
    const handleOpenChange = vi.fn();

    render(
      <Dialog open={true} onOpenChange={handleOpenChange}>
        <DialogHeader>
          <DialogTitle>Escape Test</DialogTitle>
        </DialogHeader>
      </Dialog>
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(handleOpenChange).toHaveBeenCalledWith(false);
  });
});
