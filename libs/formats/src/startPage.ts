/** The path of the start page among the static files of the web build. It has no address of its own. */
export const START_PAGE_PATH = "/start-page";

/** Stands in the start page for the public address of the app. The API writes the address there. */
export const PUBLIC_ADDRESS_MARK = "__PUBLIC_ADDRESS__";

// The server of the static files gives the file under each of these paths, or redirects to it.
const FILE_PATHS = new RegExp(`^${START_PAGE_PATH}(\\.html|/(index(\\.html)?)?)?$`);

/** Whether a path asks for the file of the start page. A read of it gets the app. */
export const isStartPageFile = (path: string) => FILE_PATHS.test(path);

/** What the web build renders for the start page: its markup and its head texts. */
export interface StartPageParts {
  body: string;
  title: string;
  description: string;
}
