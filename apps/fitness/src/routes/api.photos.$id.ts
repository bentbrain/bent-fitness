import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  photoOwnerParam,
  photosOtherAccountMessage,
} from "@bent/fitness-contracts";
import { accountHeader } from "../account-guard";
import { requireOwner } from "../server/auth";
import { signedOut } from "../server/signed-out";
import { photoResponse } from "../server/photo-store";
export const Route = createFileRoute("/api/photos/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        let owner: string;
        try {
          owner = await requireOwner();
        } catch (error) {
          return await signedOut(
            error,
            "Sign in with your byo.fitness account to view this photo.",
          );
        }
        try {
          // The page names the account it shows the photo for, so a page left
          // open while another account signs in shows none of its photos.
          if (new URL(request.url).searchParams.get(photoOwnerParam) !== owner)
            return new Response(photosOtherAccountMessage, {
              status: 409,
              headers: { "Cache-Control": "no-store", [accountHeader]: owner },
            });
          // The reply names its account, which the page checks: see
          // account-guard.
          const response = await photoResponse(
            owner,
            z.uuid().parse(params.id),
          );
          response.headers.set(accountHeader, owner);
          return response;
        } catch {
          return new Response(
            "Sign in with your byo.fitness account to view this photo.",
            { status: 403, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
