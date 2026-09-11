import { fetchLandRecordPdf } from "./goa-f114";
import {
  fetchGoaOnlinePropertyRegister,
  GOA_ONLINE_PROPERTY_REGISTER_URL,
} from "./goa-online-property-register";
import type { PropertySource } from "./types";

const goaF114: PropertySource = {
  id: "goa-f114",
  name: "Goa Form I & XIV (DSLR)",
  description:
    "Informational Record of Rights (Form I & XIV) from Goa Directorate of Settlement & Land Records.",
  region: "Goa, India",
  website: "https://dslr.goa.gov.in/f114new.aspx",
  toolName: "fetch_goa_land_record",
  enabled: true,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["district", "taluka", "village", "survey", "subdiv"],
    properties: {
      district: {
        type: "string",
        description: "District code. Example: 01 = North Goa, 02 = South Goa.",
      },
      taluka: {
        type: "string",
        description: "8-digit taluka code from the government dropdown.",
      },
      village: {
        type: "string",
        description: "8-digit village code from the government dropdown.",
      },
      survey: {
        type: "string",
        description: "Survey number.",
      },
      subdiv: {
        type: "string",
        description: "Subdivision number.",
      },
    },
  },
  async fetch(input, ocr) {
    const result = await fetchLandRecordPdf(
      {
        district: input.district,
        taluka: input.taluka,
        village: input.village,
        survey: input.survey,
        subdiv: input.subdiv,
      },
      ocr.serverUrl,
      ocr.apiKey
    );

    return {
      pdf: result.pdf,
      captchaAttempts: result.captchaAttempts,
      contentType: "application/pdf",
      filename: `goa-ror-${input.taluka}-${input.village}-${input.survey}-${input.subdiv}.pdf`,
    };
  },
};

const goaOnlinePropertyRegister: PropertySource = {
  id: "goa-online-property-register",
  name: "Goa Online Property Register (REV31)",
  description:
    "Property Register preview from goaonline.gov.in — RoR, map, registration and property tax details.",
  region: "Goa, India",
  website: GOA_ONLINE_PROPERTY_REGISTER_URL,
  toolName: "fetch_goa_online_property_register",
  enabled: false,
  statusNote:
    "Goa Online is intermittently down (logout redirect / timeouts). Scaffold ready; flip enabled when stable.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["taluka", "village", "survey", "subdiv"],
    properties: {
      taluka: {
        type: "string",
        description:
          "Taluka name as shown on Goa Online, e.g. Bardez, Salcete (not DSLR numeric code).",
      },
      village: {
        type: "string",
        description: "Village or town name.",
      },
      survey: {
        type: "string",
        description: "Survey number or PT sheet number.",
      },
      subdiv: {
        type: "string",
        description: "Subdivision or Chalta number.",
      },
      registrationNo: {
        type: "string",
        description: "Optional transaction deed registration number.",
      },
      wardNo: {
        type: "string",
        description: "Optional property tax ward number.",
      },
      houseNo: {
        type: "string",
        description: "Optional property tax house number.",
      },
    },
  },
  async fetch(input, ocr) {
    const result = await fetchGoaOnlinePropertyRegister(
      {
        taluka: input.taluka,
        village: input.village,
        survey: input.survey,
        subdiv: input.subdiv,
        registrationNo: input.registrationNo,
        wardNo: input.wardNo,
        houseNo: input.houseNo,
      },
      ocr
    );
    return result;
  },
};

const SOURCES: PropertySource[] = [goaF114, goaOnlinePropertyRegister];

export function listSources(): PropertySource[] {
  return SOURCES;
}

export function listEnabledSources(): PropertySource[] {
  return SOURCES.filter((source) => source.enabled);
}

export function getSource(id: string): PropertySource | undefined {
  return SOURCES.find((source) => source.id === id);
}

export function getSourceByToolName(toolName: string): PropertySource | undefined {
  return SOURCES.find((source) => source.toolName === toolName);
}
