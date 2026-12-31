import { expect, test, type Page } from "@playwright/test";

async function signInWithSeededUser(page: Page) {
  const password = process.env.PLAYWRIGHT_TEST_PASSWORD;
  test.skip(!password, "Set PLAYWRIGHT_TEST_PASSWORD for the seeded account checks.");
  await page.goto("/");
  await page.getByLabel("Email or username").fill("planner_test");
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Maya/ })).toBeVisible({ timeout: 90_000 });
}

test("seeded dashboard and planner API routes work over the frontend origin", async ({ page }) => {
  await page.setViewportSize({width:1440,height:1000});
  await page.goto("/");
  await expect(page.getByRole("heading", {name:"Welcome back"})).toBeVisible();
  await page.screenshot({path:"output/daybook-signin.png",fullPage:true});
  await signInWithSeededUser(page);
  await expect(page.getByText("Safe to Spend", {exact:true})).toBeVisible();
  await expect(page.locator(".panel:not([hidden])").getByText("Review the month's budget", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading",{name:"Upcoming payments"})).toBeVisible();
  await page.getByRole("button",{name:"View Safe to Spend breakdown"}).click();
  await expect(page.getByRole("dialog").getByText("Posted balance")).toBeVisible();
  await page.getByRole("button",{name:"Close",exact:true}).click();
  await page.screenshot({path:"output/daybook-dashboard.png",fullPage:true});
  const counts = await page.request.get("/api/v1/money/accounts/");
  expect(counts.ok()).toBeTruthy();
  const accounts=await counts.json() as {results:{id:string}[]};
  expect(accounts.results.length).toBeGreaterThanOrEqual(3);
  const account=accounts.results[0].id;
  const paths = [
    "today/","calendar/","projects/","tasks/","events/","me/","search/?q=budget","reviews/weekly/","reviews/monthly/",
    "reports/cash-flow/","reports/budget-actual/","reports/upcoming/","reports/tasks/","reports/savings/",
    "money/providers/?type=bank&q=FNB","money/presets/","money/categories/","money/transactions/","money/schedules/",
    "money/occurrences/","money/loans/","money/loans/totals/","money/budgets/","money/goals/","money/allocations/",
    "money/safe-to-spend/?account_id="+account,"money/accounts/"+account+"/forecast/","money/imports/","money/receipts/",
    "schema/?format=json",
  ];
  for(let index=0;index<paths.length;index+=4) await Promise.all(paths.slice(index,index+4).map(async path=>{
    const result=await page.request.get("/api/v1/"+path,{timeout:60_000});
    expect(result.status(),path).toBe(200);
  }));
  for(const path of ["/settings/accounts","/reports/transactions","/settings/bills","/settings/loans","/reports/budgets","/settings/budgets","/settings/goals","/tasks","/tasks/projects","/tasks/savings-projects","/calendar","/reports","/settings","/reports/details"]){
    await page.goto(path);
    await expect(page.locator("main h1:visible"),path).toBeVisible();
    await expect(page.getByText(/Request failed|server is unavailable/),path).toHaveCount(0);
  }
  await page.goto("/reports");
  await expect(page.getByRole("group",{name:"Expense categories"})).toBeVisible();
  const view=page.getByRole("group",{name:"Cash flow view"});
  await view.getByRole("button",{name:"Income",exact:true}).click();
  await expect(page.getByRole("group",{name:"Income categories"})).toBeVisible();
  await view.getByRole("button",{name:"Overview",exact:true}).click();
  const slices=page.getByRole("group",{name:"Cash flow categories"});
  const income=slices.getByRole("button",{name:/Earned income/});
  await income.click();
  await expect(income).toHaveAttribute("aria-pressed","true");
  await expect(page.getByRole("button",{name:"Download transactions CSV"})).toHaveCount(0);
  await page.getByRole("link",{name:"Detailed reports"}).click();
  await page.getByRole("combobox",{name:"Report",exact:true}).click();
  await page.getByRole("option",{name:"Review",exact:true}).click();
  await page.getByRole("navigation",{name:"Main navigation"}).getByRole("link",{name:"Settings"}).click();
  await page.getByRole("link",{name:"Data & downloads"}).click();
  await expect(page.getByRole("button",{name:"Download transactions CSV"})).toBeVisible();
});

test("mobile dashboard has no horizontal overflow and shows the dock", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await signInWithSeededUser(page);
  await expect(page.getByRole("navigation",{name:"Main navigation"})).toBeVisible();
  await expect(page.getByRole("button",{name:"View Safe to Spend breakdown"})).toBeVisible();
  const overflow = await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);
  await page.screenshot({path:"output/daybook-mobile.png",fullPage:true});
  await page.getByRole("link",{name:"View tasks"}).click();
  await expect(page.getByRole("heading",{level:1,name:"Tasks & projects"})).toBeVisible();
});

test("account, expense, project and task can be created through forms", async ({page}) => {
  const username=process.env.PLAYWRIGHT_PLANNER_USER;
  const password=process.env.PLAYWRIGHT_PLANNER_PASSWORD;
  test.skip(!username||!password,"Use a disposable planner account for this workflow.");
  await page.goto("/");
  await page.getByLabel("Email or username").fill(username!);
  await page.getByLabel("Password",{exact:true}).fill(password!);
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  const form=page.getByRole("dialog");
  if (!process.env.PLAYWRIGHT_SEEDED_WALLET) {
    await expect(page.getByRole("button",{name:"Add account",exact:true}).first()).toBeVisible({timeout:90000});
    await page.getByRole("button",{name:"Add account",exact:true}).first().click();
    await form.getByLabel("Account name").fill("Browser wallet");
    await form.getByRole("radio",{name:"Cash",exact:true}).check();
    await form.getByLabel("Opening balance").fill("1000");
    await form.getByRole("button",{name:"Save",exact:true}).click();
    await expect(form).toHaveCount(0,{timeout:110000});
  }
  await page.getByRole("button",{name:"Expense",exact:true}).click();
  await form.getByLabel("Paid to").fill("Browser groceries");
  await expect(form.getByRole("combobox",{name:"Account",exact:true})).toContainText("Browser wallet");
  await form.getByRole("combobox", { name:"Account", exact:true }).click();
  await form.getByRole("option",{name:"Browser wallet",exact:true}).click();
  for (const key of ["1","2","Decimal point","5","0"]) await form.getByRole("button",{name:key,exact:true}).click();
  await form.getByRole("combobox",{name:"Category",exact:true}).click();
  await form.getByRole("option",{name:"Food",exact:true}).click();
  await form.getByRole("button",{name:"Save",exact:true}).click();
  await expect(form).toHaveCount(0,{timeout:110000});
  const dock = page.getByRole("navigation", {name:"Main navigation"});
  await dock.getByRole("link", {name:"Analytics"}).click();
  await page.getByRole("link", {name:"Transactions", exact:true}).click();
  await expect(page.getByRole("button", {name:/Browser groceries.*12\.50/}).first()).toBeVisible();
  await dock.getByRole("link", {name:"Home"}).click();
  await page.getByRole("link",{name:"View tasks"}).click();
  await page.getByRole("navigation",{name:"Tasks and projects sections"}).getByRole("link",{name:"Projects",exact:true}).click();
  await page.getByRole("button",{name:"New project"}).click();
  await form.getByLabel("Title").fill("Browser project");
  await form.getByRole("button",{name:"Save",exact:true}).click();
  await page.getByRole("link",{name:/Browser project/}).click();
  await page.getByRole("button",{name:"Add task"}).click();
  await form.getByLabel("Title").fill("Browser task");
  await form.getByRole("button",{name:"Save",exact:true}).click();
  await page.getByRole("button",{name:"Edit Browser task"}).click();
  await form.getByRole("button",{name:"Complete", exact:true}).click();
  await expect(page.getByText("1 of 1 complete")).toBeVisible();
  await page.getByRole("link",{name:"All projects"}).click();
  await page.getByRole("navigation",{name:"Tasks and projects sections"}).getByRole("link",{name:"Overview",exact:true}).click();
  await page.getByRole("button",{name:"Add task",exact:true}).click();
  await form.getByLabel("Title").fill("Standalone browser task");
  await form.getByRole("button",{name:"Save",exact:true}).click();
  await expect(page.getByRole("button",{name:"Edit Standalone browser task"})).toBeVisible();
  await page.getByRole("link",{name:"Savings projects",exact:true}).click();
  await page.getByRole("button",{name:"New savings project"}).click();
  await form.getByLabel("Name",{exact:true}).fill("Browser workspace");
  await form.getByRole("button",{name:"Save",exact:true}).click();
  await page.getByRole("link",{name:/Browser workspace/}).click();
  await page.getByRole("button",{name:"Add item",exact:true}).click();
  await form.getByLabel("Item name").fill("Browser desk");
  await form.getByLabel("Planned price").fill("250");
  await form.getByRole("button",{name:"Save",exact:true}).click();
  await page.getByRole("switch",{name:"Record purchase for Browser desk"}).click();
  await expect(form.getByRole("combobox",{name:"Account"})).toContainText("Browser wallet");
  await expect(form.getByLabel("Paid amount")).toHaveValue("250.00");
  await form.getByRole("button",{name:"Record purchase",exact:true}).click();
  await expect(page.getByRole("link",{name:"View transaction"})).toBeVisible();
  const entry=await page.getByRole("link",{name:"View transaction"}).getAttribute("href");
  const transactionId=new URL(entry!,"http://localhost").searchParams.get("focus");
  const transaction=await page.request.get("/api/v1/money/transactions/"+transactionId+"/");
  expect(transaction.status()).toBe(200);
  expect((await transaction.json()).amount).toBe("-250.00");
  await page.getByRole("button",{name:"Edit project",exact:true}).click();
  await form.getByRole("button",{name:"Delete savings project",exact:true}).click();
  await form.getByRole("button",{name:"Delete",exact:true}).click();
  await expect(page.getByText("No savings projects yet.")).toBeVisible();
  const kept=await page.request.get("/api/v1/money/transactions/"+transactionId+"/");
  expect((await kept.json()).voided_at).toBeNull();
});
