import { useMutation, useQueryClient } from "@tanstack/react-query";
import { API, write } from "@/lib/api";
import type { Profile } from "@/lib/types";
import { CardPreference } from "./balance-card";
import { Card, ErrorNote, Select } from "./ui";

const themes = [
  { value: "normal", label: "Normal" },
  { value: "glass", label: "Glass" },
];

export function ThemePreference({ profile }: { profile: Profile }) {
  const client = useQueryClient();
  const key = ["planner", API + "me/"];
  const active = profile.theme === "glass" ? "glass" : "normal";
  const apply = (theme: Profile["theme"]) => client.setQueryData<Profile>(key, current =>
    current?.id === profile.id ? { ...current, theme } : current);

  const change = useMutation({
    mutationFn: (theme: "glass" | "normal") => write<Profile>(API + "me/", { theme }, { method: "PATCH" }),
    onMutate: async theme => {
      await client.cancelQueries({ queryKey: key, exact: true });
      apply(theme);
      return profile.theme;
    },
    onSuccess: updated => apply(updated.theme),
    onError: (_, __, previous) => { if (previous) apply(previous); },
  });

  return <Card title="Appearance" className="appearance">
    <fieldset className="theme-choice" disabled={change.isPending} aria-busy={change.isPending}>
      <legend className="sr-only" id="theme-label">Theme</legend>
      <Select name="theme" labelledBy="theme-label" options={themes} value={active} capsules
        onChange={value => change.mutate(value === "glass" ? "glass" : "normal")}/>
    </fieldset>
    <ErrorNote error={change.error}/>
    <CardPreference/>
  </Card>;
}
