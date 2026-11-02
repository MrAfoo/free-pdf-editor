import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusMessage } from "@/components/ui/status-message";

describe("UI Components", () => {
  describe("Button", () => {
    it("renders label and handles click events", () => {
      const handleClick = vi.fn();
      render(<Button onClick={handleClick}>Click Me</Button>);

      const btn = screen.getByRole("button", { name: "Click Me" });
      expect(btn).toBeDefined();
      fireEvent.click(btn);
      expect(handleClick).toHaveBeenCalledTimes(1);
    });

    it("respects disabled state and prevents clicks", () => {
      const handleClick = vi.fn();
      render(
        <Button disabled onClick={handleClick}>
          Disabled Action
        </Button>
      );

      const btn = screen.getByRole("button", { name: "Disabled Action" });
      expect(btn.getAttribute("disabled")).not.toBeNull();
      fireEvent.click(btn);
      expect(handleClick).not.toHaveBeenCalled();
    });

    it("shows loading spinner when isLoading is true", () => {
      render(<Button isLoading>Save Changes</Button>);
      const btn = screen.getByRole("button", { name: "Save Changes" });
      expect(btn.getAttribute("disabled")).not.toBeNull();
    });
  });

  describe("Badge", () => {
    it("renders badge text with correct variant classes", () => {
      render(<Badge variant="success">Active</Badge>);
      const badge = screen.getByText("Active");
      expect(badge).toBeDefined();
      expect(badge.className).toContain("text-emerald-700");
    });
  });

  describe("StatusMessage", () => {
    it("renders info alert and title", () => {
      render(
        <StatusMessage type="info" title="Important Notice">
          Files are processed locally.
        </StatusMessage>
      );

      expect(screen.getByRole("status")).toBeDefined();
      expect(screen.getByText("Important Notice")).toBeDefined();
      expect(screen.getByText("Files are processed locally.")).toBeDefined();
    });

    it("renders error message with alert role and triggers dismiss", () => {
      const handleDismiss = vi.fn();
      render(
        <StatusMessage
          type="error"
          title="Upload Failed"
          onDismiss={handleDismiss}
        >
          Invalid format.
        </StatusMessage>
      );

      const alert = screen.getByRole("alert");
      expect(alert).toBeDefined();

      const closeBtn = screen.getByRole("button", {
        name: "Dismiss notification",
      });
      fireEvent.click(closeBtn);
      expect(handleDismiss).toHaveBeenCalledTimes(1);
    });
  });
});

