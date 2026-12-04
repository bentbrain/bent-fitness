import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  photoOwnerParam,
  photosOtherAccountMessage,
} from "@bent/fitness-contracts";
import { requireOwner } from "../server/auth";
import { photoResponse } from "../server/photo-store";
export const Route = createFileRoute("/api/photos/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const owner = await requireOwner();
          // The page names the account it shows the photo for, so a page left
          // open while another account signs in shows none of its photos.
          if (new URL(request.url).searchParams.get(photoOwnerParam) !== owner)
            return new Response(photosOtherAccountMessage, {
              status: 409,
              headers: { "Cache-Control": "no-store" },
            });
          return await photoResponse(owner, z.uuid().parse(params.id));
        } catch {
          return new Response(
            "Sign in with your Fitness account to view this photo.",
            { status: 403, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
