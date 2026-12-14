"use client";

import { Search } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";

import { useSessionStringState } from "@/hooks/use-session-string-state";

import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { useRouter } from "@/i18n/navigation";
import { ENGINE_OPTIONS } from "@/lib/lookup/engine-options";
import { mapLookupLanguage } from "@/lib/lookup/map-lookup-language";
import { EUROPEAN_VEHICLE_MAKES } from "@/lib/mocks/vehicle-makes";
import type { LookupFuelType } from "@/types/lookup";

const BASE_FUEL_OPTIONS = [
  "diesel",
  "electric",
  "gpl",
  "hybrid",
] as const satisfies readonly LookupFuelType[];
// Ethanol-capable cars are only common in some markets: Brazil (flex and
// legacy "a álcool" cars) and the US (E85 flex-fuel). Elsewhere they would
// just add noise to the select.
const REGIONAL_FUEL_OPTIONS: Partial<
  Record<string, readonly LookupFuelType[]>
> = {
  "pt-BR": ["flex", "ethanol"],
  "en-US": ["flex"],
};

function getFuelOptions(locale: string): readonly LookupFuelType[] {
  return [
    "gasoline",
    ...(REGIONAL_FUEL_OPTIONS[locale] ?? []),
    ...BASE_FUEL_OPTIONS,
  ];
}

const DOOR_OPTIONS = [2, 3, 4, 5] as const;
const ELECTRIC_ENGINE_SENTINEL = "electric";
const MIN_YEAR = 1900;
const MAX_YEAR = new Date().getFullYear() + 1;

function isYearInRange(value: string): boolean {
  const year = Number(value);
  return Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR;
}

const SEARCH_PULSE_TRANSITION = {
  duration: 1.2,
  repeat: Infinity,
  repeatDelay: 2,
  ease: "easeOut",
} as const;

interface VehicleSearchFormProps {
  isDatabaseUp: boolean;
}

export function VehicleSearchForm({ isDatabaseUp }: VehicleSearchFormProps) {
  const t = useTranslations("search");
  const router = useRouter();
  const locale = useLocale();

  // Field values are kept in sessionStorage so switching the site language
  // (which remounts this form) does not wipe what the user typed.
  const [make, setMake] = useSessionStringState("vehicle-search:make");
  const [model, setModel] = useSessionStringState("vehicle-search:model");
  const [name, setName] = useSessionStringState("vehicle-search:name");
  const [year, setYear] = useSessionStringState("vehicle-search:year");
  const [engine, setEngine] = useSessionStringState("vehicle-search:engine");
  const [fuel, setFuel] = useSessionStringState("vehicle-search:fuel");
  const [doors, setDoors] = useSessionStringState("vehicle-search:doors");
  const [invalidFields, setInvalidFields] = useState<Set<string>>(new Set());
  const [yearRangeError, setYearRangeError] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [widgetResetSignal, setWidgetResetSignal] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showCaptchaError, setShowCaptchaError] = useState(false);
  const [searchErrorKey, setSearchErrorKey] = useState<
    "searchError" | "searchUnavailable" | "searchInvalidCriteria" | null
  >(null);

  const isElectric = fuel === ELECTRIC_ENGINE_SENTINEL;
  const effectiveEngine = isElectric ? ELECTRIC_ENGINE_SENTINEL : engine.trim();
  const prefersReducedMotion = useReducedMotion();
  const isFullSearch = Boolean(
    make.trim() && model.trim() && year.trim() && effectiveEngine && fuel
  );
  const isSearchDisabled = isFullSearch && (!turnstileToken || isSubmitting);
  const shouldPulseSearch = !prefersReducedMotion && !isSearchDisabled;

  function resetWidget() {
    setTurnstileToken(null);
    setWidgetResetSignal((signal) => signal + 1);
  }

  function clearFieldError(field: string, value: string) {
    if (!value.trim()) return;
    setInvalidFields((current) => {
      if (!current.has(field)) return current;
      const next = new Set(current);
      next.delete(field);
      return next;
    });
  }

  // Called only after a successful lookup: clears what was typed (and the
  // stored copy, since each setter writes to sessionStorage) so the form is
  // empty when the user comes back to it.
  function clearFormFields() {
    setMake("");
    setModel("");
    setName("");
    setYear("");
    setEngine("");
    setFuel("");
    setDoors("");
    setInvalidFields(new Set());
    setYearRangeError(false);
    setShowCaptchaError(false);
    setSearchErrorKey(null);
    resetWidget();
  }

  async function submitFullSearch() {
    if (!turnstileToken) return;

    setIsSubmitting(true);
    setShowCaptchaError(false);
    setSearchErrorKey(null);

    try {
      const response = await fetch("/api/lookup/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brand: make.trim(),
          model: model.trim(),
          name: name.trim() || undefined,
          year: Number(year.trim()),
          engine: effectiveEngine,
          fuelType: fuel,
          doors: doors ? Number(doors) : null,
          language: mapLookupLanguage(locale),
          turnstileToken,
        }),
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;

        if (data?.error === "TURNSTILE_REQUIRED") {
          setShowCaptchaError(true);
          resetWidget();
        } else if (data?.error === "INVALID_CRITERIA") {
          setSearchErrorKey("searchInvalidCriteria");
        } else if (data?.error === "LOOKUP_UNAVAILABLE") {
          setSearchErrorKey("searchUnavailable");
        } else {
          setSearchErrorKey("searchError");
        }
        setIsSubmitting(false);
        return;
      }

      const { href } = (await response.json()) as { href: string };
      clearFormFields();
      router.push(href);
    } catch {
      setSearchErrorKey("searchUnavailable");
      setIsSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!isFullSearch) {
      const missing = new Set<string>();
      if (!make.trim()) missing.add("make");
      if (!model.trim()) missing.add("model");
      if (!year.trim()) missing.add("year");
      if (!fuel) missing.add("fuel");
      if (!isElectric && !engine.trim()) missing.add("engine");
      setInvalidFields(missing);
      setYearRangeError(false);
      return;
    }

    if (!isYearInRange(year.trim())) {
      setInvalidFields(new Set());
      setYearRangeError(true);
      return;
    }

    setInvalidFields(new Set());
    setYearRangeError(false);
    void submitFullSearch();
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-foreground">{t("title")}</h2>
        {/* A live status, not content: keep it out of search snippets. */}
        <Badge variant="secondary" className="gap-1.5" data-nosnippet="">
          <span
            className={
              isDatabaseUp
                ? "size-1.5 rounded-full bg-emerald-500"
                : "size-1.5 rounded-full bg-destructive"
            }
            aria-hidden="true"
          />
          {isDatabaseUp ? t("statusActive") : t("statusInactive")}
        </Badge>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate>
          <FieldGroup>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field data-invalid={invalidFields.has("make")}>
                <FieldLabel htmlFor="vehicle-make" required>
                  {t("fields.make")}
                </FieldLabel>
                <Combobox
                  items={EUROPEAN_VEHICLE_MAKES}
                  // Only makes from the list can be selected; unmatched typed
                  // text is cleared by Base UI when the popup closes.
                  value={make || null}
                  onValueChange={(value) => {
                    const nextMake = value ?? "";
                    setMake(nextMake);
                    clearFieldError("make", nextMake);
                  }}
                >
                  <ComboboxInput
                    id="vehicle-make"
                    name="make"
                    placeholder={t("fields.makePlaceholder")}
                    className="h-11 w-full"
                  />
                  <ComboboxContent>
                    <ComboboxEmpty>{t("fields.makeNoResults")}</ComboboxEmpty>
                    <ComboboxList>
                      <ComboboxCollection>
                        {(item: string) => (
                          <ComboboxItem key={item} value={item}>
                            {item}
                          </ComboboxItem>
                        )}
                      </ComboboxCollection>
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
                {invalidFields.has("make") && (
                  <FieldError>{t("errors.required")}</FieldError>
                )}
              </Field>

              <Field data-invalid={invalidFields.has("model")}>
                <FieldLabel htmlFor="vehicle-model" required>
                  {t("fields.model")}
                </FieldLabel>
                <Input
                  id="vehicle-model"
                  name="model"
                  value={model}
                  onChange={(event) => {
                    setModel(event.target.value);
                    clearFieldError("model", event.target.value);
                  }}
                  placeholder={t("fields.modelPlaceholder")}
                  className="h-11"
                />
                {invalidFields.has("model") && (
                  <FieldError>{t("errors.required")}</FieldError>
                )}
              </Field>

              <Field data-invalid={invalidFields.has("name")}>
                <FieldLabel htmlFor="vehicle-name">
                  {t("fields.name")}
                </FieldLabel>
                <Input
                  id="vehicle-name"
                  name="name"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    clearFieldError("name", event.target.value);
                  }}
                  placeholder={t("fields.namePlaceholder")}
                  className="h-11"
                />
                {invalidFields.has("name") && (
                  <FieldError>{t("errors.required")}</FieldError>
                )}
              </Field>

              <Field
                data-invalid={invalidFields.has("year") || yearRangeError}
              >
                <FieldLabel htmlFor="vehicle-year" required>
                  {t("fields.year")}
                </FieldLabel>
                <Input
                  id="vehicle-year"
                  name="year"
                  type="number"
                  inputMode="numeric"
                  value={year}
                  onChange={(event) => {
                    setYear(event.target.value);
                    clearFieldError("year", event.target.value);
                    setYearRangeError(false);
                  }}
                  placeholder={t("fields.yearPlaceholder")}
                  className="h-11"
                />
                {invalidFields.has("year") && (
                  <FieldError>{t("errors.required")}</FieldError>
                )}
                {yearRangeError && (
                  <FieldError>
                    {t("errors.yearRange", { min: MIN_YEAR, max: MAX_YEAR })}
                  </FieldError>
                )}
              </Field>

              <Field data-invalid={invalidFields.has("fuel")}>
                <FieldLabel htmlFor="vehicle-fuel" required>
                  {t("fields.fuel")}
                </FieldLabel>
                <NativeSelect
                  id="vehicle-fuel"
                  name="fuel"
                  value={fuel}
                  onChange={(event) => {
                    setFuel(event.target.value);
                    clearFieldError("fuel", event.target.value);
                  }}
                  className="h-11 [&_select]:h-11"
                >
                  <NativeSelectOption value="">
                    {t("fields.fuelPlaceholder")}
                  </NativeSelectOption>
                  {getFuelOptions(locale).map((option) => (
                    <NativeSelectOption key={option} value={option}>
                      {t(`fuelOptions.${option}`)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                {invalidFields.has("fuel") && (
                  <FieldError>{t("errors.required")}</FieldError>
                )}
              </Field>

              {!isElectric && (
                <Field data-invalid={invalidFields.has("engine")}>
                  <FieldLabel htmlFor="vehicle-engine" required>
                    {t("fields.engine")}
                  </FieldLabel>
                  <NativeSelect
                    id="vehicle-engine"
                    name="engine"
                    value={engine}
                    onChange={(event) => {
                      setEngine(event.target.value);
                      clearFieldError("engine", event.target.value);
                    }}
                    className="h-11 [&_select]:h-11"
                  >
                    <NativeSelectOption value="">
                      {t("fields.enginePlaceholder")}
                    </NativeSelectOption>
                    {ENGINE_OPTIONS.map((option) => (
                      <NativeSelectOption key={option} value={option}>
                        {option}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {invalidFields.has("engine") && (
                    <FieldError>{t("errors.required")}</FieldError>
                  )}
                </Field>
              )}

              <Field>
                <FieldLabel htmlFor="vehicle-doors">
                  {t("fields.doors")}
                </FieldLabel>
                <NativeSelect
                  id="vehicle-doors"
                  name="doors"
                  value={doors}
                  onChange={(event) => setDoors(event.target.value)}
                  className="h-11 [&_select]:h-11"
                >
                  <NativeSelectOption value="">
                    {t("fields.doorsPlaceholder")}
                  </NativeSelectOption>
                  {DOOR_OPTIONS.map((option) => (
                    <NativeSelectOption key={option} value={String(option)}>
                      {option}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            </div>

            {isFullSearch && (
              <TurnstileWidget
                onSuccess={(token) => {
                  setTurnstileToken(token);
                  setShowCaptchaError(false);
                }}
                onExpire={() => setTurnstileToken(null)}
                onError={() => setTurnstileToken(null)}
                resetSignal={widgetResetSignal}
              />
            )}

            {showCaptchaError && <FieldError>{t("captchaError")}</FieldError>}
            {searchErrorKey && <FieldError>{t(searchErrorKey)}</FieldError>}

            <motion.div
              className="flex w-full flex-col rounded-lg"
              animate={
                shouldPulseSearch
                  ? {
                      boxShadow: [
                        "0 0 0 0 oklch(0.702 0.2 45.1 / 55%)",
                        "0 0 0 12px oklch(0.702 0.2 45.1 / 0%)",
                      ],
                    }
                  : { boxShadow: "0 0 0 0 oklch(0.702 0.2 45.1 / 0%)" }
              }
              transition={
                shouldPulseSearch ? SEARCH_PULSE_TRANSITION : undefined
              }
            >
              <Button
                type="submit"
                className="h-11 w-full gap-2 sm:w-auto"
                disabled={isSearchDisabled}
              >
                {isSubmitting ? (
                  <Spinner aria-hidden="true" />
                ) : (
                  <motion.span
                    className="inline-flex"
                    animate={
                      shouldPulseSearch
                        ? { scale: [1, 1.25, 1], rotate: [0, -12, 0] }
                        : { scale: 1, rotate: 0 }
                    }
                    transition={
                      shouldPulseSearch ? SEARCH_PULSE_TRANSITION : undefined
                    }
                  >
                    <Search aria-hidden="true" />
                  </motion.span>
                )}
                {isSubmitting ? t("verifying") : t("submit")}
              </Button>
            </motion.div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
