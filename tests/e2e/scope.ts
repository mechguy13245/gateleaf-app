import { expect, type Page } from "@playwright/test";

// The Travelers checklist used to appear after ticking one long statement.
// It now needs the traveler's state (decides the visa office) and five
// yes/no answers. This confirms the VFS New Delhi route for the selected
// traveler, as a resident of `state`.
export async function confirmNewDelhiRoute(page: Page, state = "Haryana") {
  const field = page.getByRole("combobox", {
    name: /state or union territory/,
  });
  await field.fill(state);
  await page.getByRole("option", { name: new RegExp("^" + state) }).click();
  const answer = (question: RegExp, choice: "Yes" | "No") =>
    page
      .getByRole("group", { name: question })
      .getByRole("button", { name: choice, exact: true })
      .click();
  await answer(/ordinary Indian passport/, "Yes");
  await answer(/18 or older/, "Yes");
  await answer(/for a holiday/, "Yes");
  await answer(/own money/, "Yes");
  await answer(/acting as guarantor/, "No");
  await expect(page.getByText("Applying through VFS New Delhi")).toBeVisible();
}
