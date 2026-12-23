import type { HandleClientError } from "@sveltejs/kit/hooks";

export const handleError: HandleClientError = ({ error }) => {
  window["__tbClientErrors"]?.report("kit", error);
};
