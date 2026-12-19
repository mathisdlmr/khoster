{{- define "khoster.operatorLabels" -}}
app.kubernetes.io/name: khoster-operator
app.kubernetes.io/part-of: khoster
app.kubernetes.io/version: {{ .Values.operator.image.tag | quote }}
{{- end }}

{{- define "khoster.operatorSelector" -}}
app.kubernetes.io/name: khoster-operator
{{- end }}
