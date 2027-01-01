import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ItemDetailsPage } from "../pages/ItemDetailsPage";
import { ReportLostPage } from "../pages/ReportLostPage";
import { ReportFoundPage } from "../pages/ReportFoundPage";
import { itemService } from "../services/itemService";

vi.mock("../services/itemService", () => ({
  itemService: {
    createLost: vi.fn(),
    createFound: vi.fn(),
    listMyItems: vi.fn(),
    getItem: vi.fn(),
    updateItem: vi.fn(),
    fetchItemImageBlobUrl: vi.fn(),
    closeItem: vi.fn(),
    deleteItem: vi.fn(),
  },
}));

vi.mock("../services/journeyService", () => ({
  journeyService: {
    createJourney: vi.fn(),
  },
}));

describe("Lost & Found Item Forms and Upload Validation", () => {
  it("validates invalid image MIME type and submits valid lost item", async () => {
    const user = userEvent.setup();
    vi.mocked(itemService.createLost).mockResolvedValueOnce({
      id: 10,
      owner_id: 1,
      report_type: "lost",
      item_name: "Black Laptop Bag",
      category: "bag",
      description: "Black laptop bag with red keychain",
      color: "black",
      brand: null,
      identifying_features: {},
      has_image: true,
      has_private_verification: true,
      location: "College Bus Stop A",
      reported_at: "2026-10-15T09:00:00Z",
      status: "active",
      created_at: "2026-10-15T09:00:00Z",
      updated_at: "2026-10-15T09:00:00Z",
    });

    const { container } = render(
      <MemoryRouter>
        <ReportLostPage />
      </MemoryRouter>
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const badFile = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.change(fileInput, { target: { files: [badFile] } });

    expect(screen.getByRole("alert")).toHaveTextContent(
      /Only JPEG, PNG, and WebP images are supported/i
    );

    const validFile = new File([new Uint8Array([1, 2, 3])], "bag.png", {
      type: "image/png",
    });
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    expect(screen.queryByText(/Private Ownership Detail/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Verification question/i)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Item name/i), "Black Laptop Bag");
    await user.type(
      screen.getByPlaceholderText(/Black laptop bag with a red keychain/i),
      "Black laptop bag with red keychain"
    );
    await user.type(screen.getByLabelText(/Lost location name/i), "College Bus Stop A");
    await user.click(screen.getByRole("button", { name: /Submit Lost Report/i }));

    await waitFor(() => {
      expect(itemService.createLost).toHaveBeenCalledTimes(1);
    });
  });

  it("submits found item report and displays backend confirmation", async () => {
    const user = userEvent.setup();
    vi.mocked(itemService.createFound).mockResolvedValueOnce({
      id: 21,
      owner_id: 2,
      report_type: "found",
      item_name: "Dark Backpack",
      category: "bag",
      description: "Found a dark backpack near Bus Stop B",
      color: "dark",
      brand: null,
      identifying_features: {},
      has_image: false,
      has_private_verification: false,
      location: "Bus Stop B",
      reported_at: "2026-10-15T09:30:00Z",
      status: "active",
      created_at: "2026-10-15T09:30:00Z",
      updated_at: "2026-10-15T09:30:00Z",
    });

    render(
      <MemoryRouter>
        <ReportFoundPage />
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/Item name/i), "Dark Backpack");
    await user.type(
      screen.getByPlaceholderText(/Found a dark-coloured backpack/i),
      "Found a dark backpack near Bus Stop B"
    );
    await user.type(screen.getByLabelText(/Found location/i), "Bus Stop B");
    await user.click(screen.getByRole("button", { name: /Submit Found Report/i }));

    await waitFor(() => {
      expect(itemService.createFound).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("status")).toHaveTextContent(/Found report #21/i);
    });
  });

  it("edits an active item report through PUT /items/{id} via ItemDetailsPage", async () => {
    const user = userEvent.setup();
    vi.mocked(itemService.getItem).mockResolvedValueOnce({
      id: 35,
      owner_id: 1,
      report_type: "lost",
      item_name: "Black Laptop Bag",
      category: "bag",
      description: "Black backpack lost near Stop A",
      color: "black",
      brand: "Dell",
      identifying_features: {},
      has_image: false,
      has_private_verification: false,
      location: "Campus Bus Stop A",
      location_category: "Bus",
      reported_at: "2026-12-27T09:00:00Z",
      status: "active",
      created_at: "2026-12-27T09:00:00Z",
      updated_at: "2026-12-27T09:00:00Z",
    });
    vi.mocked(itemService.updateItem).mockResolvedValueOnce({
      id: 35,
      owner_id: 1,
      report_type: "lost",
      item_name: "Matte Black Laptop Bag",
      category: "bag",
      description: "Black backpack lost near Stop A",
      color: "matte black",
      brand: "Dell",
      identifying_features: {},
      has_image: false,
      has_private_verification: false,
      location: "Campus Bus Stop A",
      location_category: "Bus",
      reported_at: "2026-12-27T09:00:00Z",
      status: "active",
      created_at: "2026-12-27T09:00:00Z",
      updated_at: "2026-12-27T09:05:00Z",
    });

    render(
      <MemoryRouter initialEntries={["/items/35"]}>
        <Routes>
          <Route path="/items/:itemId" element={<ItemDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("Black Laptop Bag")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Edit Report/i }));

    const nameInput = screen.getByLabelText(/Item Name/i);
    await user.clear(nameInput);
    await user.type(nameInput, "Matte Black Laptop Bag");
    const colorInput = screen.getByLabelText(/Colour/i);
    await user.clear(colorInput);
    await user.type(colorInput, "matte black");

    await user.click(screen.getByRole("button", { name: /Save Report Changes/i }));

    await waitFor(() => {
      expect(itemService.updateItem).toHaveBeenCalledWith(
        35,
        expect.objectContaining({
          item_name: "Matte Black Laptop Bag",
          color: "matte black",
        })
      );
      expect(screen.getByRole("status")).toHaveTextContent(/Report updated successfully/i);
      expect(screen.getByText("Matte Black Laptop Bag")).toBeInTheDocument();
    });
  });
});
