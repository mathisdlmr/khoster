{{- define "khoster.operatorLabels" -}}
app.kubernetes.io/name: khoster-operator
app.kubernetes.io/part-of: khoster
app.kubernetes.io/version: {{ .Values.operator.image.tag | quote }}
{{- end }}

{{- define "khoster.operatorSelector" -}}
app.kubernetes.io/name: khoster-operator
{{- end }}

{{/* Labels of a platform component. Usage: include "khoster.labels" (dict "name" "khoster-api" "version" .Values.api.image.tag) */}}
{{- define "khoster.labels" -}}
app.kubernetes.io/name: {{ .name }}
app.kubernetes.io/part-of: khoster
app.kubernetes.io/version: {{ .version | quote }}
{{- end }}

{{/* Pod and container security contexts: PSS restricted, homelab conventions. */}}
{{- define "khoster.podSecurityContext" -}}
runAsNonRoot: true
runAsUser: 1000
runAsGroup: 1000
seccompProfile:
  type: RuntimeDefault
{{- end }}

{{- define "khoster.containerSecurityContext" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities:
  drop: ["ALL"]
{{- end }}

{{/* Environment shared by the api, the worker and the migrations (apps/api/src/config.ts). */}}
{{- define "khoster.backendEnv" -}}
- name: NODE_ENV
  value: production
- name: LOG_LEVEL
  value: {{ .Values.logLevel | quote }}
- name: DATABASE_URL # written by CloudNativePG for the Cluster khoster-db
  valueFrom:
    secretKeyRef:
      name: khoster-db-app
      key: uri
- name: REDIS_URL
  value: redis://khoster-redis:6379
- name: WEB_URL
  value: https://{{ .Values.hostname }}
- name: JWT_SECRET
  valueFrom:
    secretKeyRef:
      name: khoster-secrets
      key: JWT_SECRET
- name: SMTP_HOST
  valueFrom:
    secretKeyRef:
      name: khoster-secrets
      key: SMTP_HOST
- name: SMTP_PORT
  value: {{ .Values.smtp.port | quote }}
- name: SMTP_FROM
  value: {{ .Values.smtp.from | quote }}
- name: S3_ENDPOINT
  value: {{ .Values.garage.endpoint | quote }}
- name: S3_UPLOADS_BUCKET
  value: {{ .Values.garage.uploadsBucket | quote }}
- name: S3_ACCESS_KEY_ID
  valueFrom:
    secretKeyRef:
      name: khoster-secrets
      key: S3_ACCESS_KEY_ID
- name: S3_SECRET_ACCESS_KEY
  valueFrom:
    secretKeyRef:
      name: khoster-secrets
      key: S3_SECRET_ACCESS_KEY
{{- end }}

{{- define "khoster.apiImage" -}}
"{{ .Values.api.image.repository }}:{{ required "api.image.tag is required" .Values.api.image.tag }}"
{{- end }}
