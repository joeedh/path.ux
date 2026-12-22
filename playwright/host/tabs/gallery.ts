import { UIBase, pickAssetPopup } from "../../../scripts/pathux";
import type {
  AssetGallery,
  AssetGalleryGrid,
  Container,
  GalleryChangeEvent,
  GalleryConfirmEvent,
  GalleryItem,
  IContextBase,
  PopupCloseMode,
  PopupContainer,
} from "../../../scripts/pathux";

/**
 * Fills the Gallery tab with a synthetic asset library. The thumbnails are drawn here rather
 * than fetched so the Playwright specs that drive it need no image files.
 */
export function buildGallery(tab: Container, ctx: IContextBase) {
  const swatch = (index: number) => {
    const size = 64;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;

    const g = canvas.getContext("2d")!;
    g.fillStyle = `hsl(${(index * 37) % 360}, 65%, 60%)`;
    g.fillRect(0, 0, size, size);
    g.fillStyle = "rgba(20, 20, 20, 1.0)";
    g.font = "16px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(index), size * 0.5, size * 0.5);

    return canvas;
  };

  const items: GalleryItem[] = [];
  for (let i = 0; i < 200; i++) {
    items.push({
      id        : "item-" + i,
      label     : "Item " + i,
      searchTags: [i % 2 === 0 ? "even" : "odd"],
      image     : () => Promise.resolve(swatch(i)),
    });
  }

  const grid = UIBase.createElement<AssetGalleryGrid>("assetgallerygrid-x");
  grid.setAttribute("data-testid", "gallery-grid");
  grid.style.width = "380px";
  grid.style.height = "300px";

  tab.add(grid);
  grid.setItems(items);

  // the specs read the last event back off the page rather than through a locator
  const record = (kind: string, id: string | undefined) => {
    (window as unknown as { galleryEvents: string[] }).galleryEvents ??= [];
    (window as unknown as { galleryEvents: string[] }).galleryEvents.push(kind + ":" + id);
  };
  grid.addEventListener("change", (e) => record("change", (e as GalleryChangeEvent).selection.id));
  grid.addEventListener("confirm", (e) =>
    record("confirm", (e as GalleryConfirmEvent).selection.id)
  );

  // list mode with a renderer of its own, counted so the specs can see create run once per
  // pooled row while bind runs for every item scrolled past
  const rows = UIBase.createElement<AssetGalleryGrid>("assetgallerygrid-x");
  rows.setAttribute("data-testid", "gallery-rows");
  rows.style.width = "380px";
  rows.style.height = "300px";
  rows.mode = "list";

  const counts = ((window as unknown as { rowCalls: Record<string, number> }).rowCalls = {
    create: 0,
    bind  : 0,
  });
  rows.rowRenderer = {
    create(box) {
      counts.create++;
      box.dom.appendChild(document.createElement("span"));
    },
    bind(box, item) {
      counts.bind++;
      box.dom.firstElementChild!.textContent = item ? "row-" + item.id : "";
    },
  };

  tab.add(rows);
  rows.setItems(items);

  const gallery = UIBase.createElement<AssetGallery>("assetgallery-x");
  gallery.setAttribute("data-testid", "gallery");
  tab.add(gallery);
  gallery.setItems(items);

  const pick = tab.button("Pick…", () => {
    pickAssetPopup(pick, { items }).then((item) => record("picked", item?.id));
  });
  pick.setAttribute("data-testid", "gallery-pick");
  pick.description = "Choose an item through the gallery popup";

  // one bare popup per close mode, so the specs can tell the modes apart by gesture alone
  for (const mode of ["click", "move", "click-move"] as PopupCloseMode[]) {
    const open = tab.button(String(mode), () => {
      // opened at a fixed corner so the specs know where it is not
      const popup = ctx.screen.popup(open, 100, 100, mode) as PopupContainer;
      popup.label("popup " + String(mode));
      popup.setAttribute("data-testid", "popup-" + String(mode));
      popup.flushUpdate();
    });
    open.setAttribute("data-testid", "open-" + String(mode));
    open.description = `Open a popup that closes on ${String(mode)}`;
  }
}
