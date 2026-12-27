import {
  AssetGallery,
  pickAssetPopup,
  simple,
  UIBase,
  type GalleryChangeEvent,
  type GalleryConfirmEvent,
  type GalleryRowRenderer,
  type IContextBase,
  type Label,
  ThumbnailCache,
} from "path.ux";

import { registerSection } from "../registry";
import { sectionBody } from "../body";
import { makeSwatches, swatchHue } from "./items";

/** The list-mode row: the swatch's name above its hue. */
const rowRenderer: GalleryRowRenderer = {
  create(box) {
    box.dom.appendChild(document.createElement("b"));
    box.dom.appendChild(document.createElement("small"));
  },
  bind(box, item) {
    const [name, hue] = box.dom.children;
    name.textContent = item?.label ?? "";
    hue.textContent = item === undefined ? "" : `hue ${swatchHue(Number(item.id.split("-")[1]))}`;
  },
};

/**
 * The asset gallery: a searchable, virtualized grid of generated thumbnails, with the
 * selection and the confirmed choice reported as DOM events, and the same items in a popup.
 */
export class GalleryEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
showcase.GalleryEditor {
}
`;

  static define() {
    return {
      tagname : "showcase-gallery-x",
      areaname: "showcase_gallery",
      uiname  : "Gallery",
      icon    : -1,
    };
  }

  private readonly items = makeSwatches();
  /** Shared by the grid and the popup, so the popup draws from thumbnails already decoded. */
  private readonly cache = new ThumbnailCache();

  init() {
    super.init();

    const body = sectionBody(this, this.container);
    body.label("Asset gallery");
    body.label("Search filters the grid. A click selects, a double-click or Enter confirms.");

    const selected = body.label("Selected: none").playwrightId("gallery-selected") as Label;
    const chosen = body.label("Chosen: none").playwrightId("gallery-chosen") as Label;

    const gallery = UIBase.constructElement<AssetGallery<CTX>>("assetgallery-x", this.ctx);
    gallery.cache = this.cache;
    gallery.rowRenderer = rowRenderer;
    gallery.playwrightId("gallery");
    body.add(gallery);
    gallery.setItems(this.items);

    gallery.addEventListener("change", (e) => {
      selected.text = `Selected: ${(e as GalleryChangeEvent).selection.item?.label ?? "none"}`;
    });
    gallery.addEventListener("confirm", (e) => {
      chosen.text = `Chosen: ${(e as GalleryConfirmEvent).selection.item?.label ?? "none"}`;
    });

    const pick = body.button("Pick in a popup...", async () => {
      const item = await pickAssetPopup(pick, {
        items : this.items,
        active: gallery.active,
        cache : this.cache,
      });
      chosen.text = `Chosen: ${item?.label ?? "none"}`;
    });
    pick.playwrightId("gallery-pick");
  }

  copy() {
    return UIBase.createElement(GalleryEditor.define().tagname) as GalleryEditor<CTX>;
  }
}
simple.Editor.register(GalleryEditor);

registerSection({
  name   : "Gallery",
  summary: "A searchable, virtualized thumbnail grid, its events, and a picker popup",
  doc    : "documentation/gallery.md",
});
