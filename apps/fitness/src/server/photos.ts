import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  PhotoUpload,
  photoOtherAccountMessage,
  photosOtherAccountMessage,
} from "@bent/fitness-contracts";
import { requireOwner } from "./auth";
import { photoList, photoRemove, photoSave } from "./photo-store";

// The Settings screen imports this module, so it holds only server functions.
// Database access stays in photo-store, which the browser bundle never loads.

/** Thrown for a photo change made in another account than the one signed in. */
class PhotoOtherAccount extends Error {
  constructor() {
    super(photoOtherAccountMessage);
  }
}
/** The signed-in account, when it's the one the page made the change in. */
async function requirePhotoOwner(madeIn: string) {
  const owner = await requireOwner();
  if (owner !== madeIn) throw new PhotoOtherAccount();
  return owner;
}
const madeIn = z.string().min(1).max(200);

/** Thrown for a photo list asked for by another account's page. */
class PhotosOtherAccount extends Error {
  constructor() {
    super(photosOtherAccountMessage);
  }
}
/** The photos of the account the page shows, when it's the one signed in. */
export const listPhotos = createServerFn({ method: "GET" })
  .validator(z.object({ owner: madeIn }).strict())
  .handler(async ({ data }) => {
    const owner = await requireOwner();
    if (owner !== data.owner) throw new PhotosOtherAccount();
    return (await photoList(owner)).map(({ id, name, type }) => ({
      id,
      name,
      content_type: type,
    }));
  });

/** Saves a photo for the account the page chose it in. */
export const uploadPhoto = createServerFn({ method: "POST" })
  .validator(z.object({ owner: madeIn, photo: PhotoUpload }).strict())
  .handler(async ({ data }) =>
    photoSave(await requirePhotoOwner(data.owner), data.photo),
  );
/** Removes a photo for the account the page removed it in. */
export const deletePhoto = createServerFn({ method: "POST" })
  .validator(z.object({ owner: madeIn, id: z.string().uuid() }).strict())
  .handler(async ({ data }) =>
    photoRemove(await requirePhotoOwner(data.owner), data.id),
  );
