// Notes, links and pictures on the worker side.
import type { Model } from "./engine-wasm/wasm.js";
import type { Anchor, Link, Note, PictureInfo } from "./extras";
import type { PictureLook } from "./picdraw";

export function makeExtraOps(m: () => Model) {
  return {
    notes: (sheet: number): Note[] => m().getComments(sheet) as unknown as Note[],
    setNote: (sheet: number, cell: string, text: string, author: string) => m().setComment(sheet, cell, text, author),
    links: (sheet: number): Link[] => m().getHyperlinks(sheet) as unknown as Link[],
    setLink: (sheet: number, range: string, link: Link | null) => m().setHyperlink(sheet, range, link as never),
    pictures: (sheet: number): PictureInfo[] => m().getPictures(sheet) as unknown as PictureInfo[],
    pictureData: (sheet: number, index: number): Uint8Array => m().getPictureData(sheet, index),
    addPicture: (sheet: number, place: Anchor & { name: string; description: string; format: string }, data: Uint8Array): number => m().addPicture(sheet, place as never, data),
    setPicturePlace: (sheet: number, index: number, place: Anchor & { name: string; description: string; format: string }) => m().setPicturePlace(sheet, index, place as never),
    setPictureLook: (sheet: number, index: number, look: PictureLook) => m().setPictureLook(sheet, index, look as never),
    removePicture: (sheet: number, index: number) => m().removePicture(sheet, index),
  };
}
