import { createContext, useContext } from 'react';
import type { MemberSettings } from '../../shell/member-settings.ts';
import type { TemplateSettings } from '@tidynotebook/core';

export const TemplatesContext = createContext<MemberSettings<TemplateSettings>>(
  {
    settings: { status: 'loading' },
    save: () => Promise.resolve(null),
    saveProblem: null,
  },
);

/** Reads the template settings of the open workspace. */
export function useTemplates(): MemberSettings<TemplateSettings> {
  return useContext(TemplatesContext);
}
