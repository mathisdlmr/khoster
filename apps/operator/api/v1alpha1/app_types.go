/*
Copyright 2026.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

package v1alpha1

import (
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime"
)

// AppType selects the platform-provided runtime: it decides the uid and the writable directories.
// +kubebuilder:validation:Enum=static;react;nextjs
type AppType string

const (
	AppTypeStatic AppType = "static"
	AppTypeReact  AppType = "react"
	AppTypeNextJS AppType = "nextjs"
)

// AppSpec defines the desired state of a hosted site. Users never pick raw Kubernetes values:
// the operator derives the Deployment, Service and Ingress from these fields.
type AppSpec struct {
	// +required
	Type AppType `json:"type"`

	// Image pinned by digest, as built by khoster-builds. A tag could be moved under a running site.
	// +kubebuilder:validation:MaxLength=512
	// +kubebuilder:validation:Pattern=`^[^@\s]+@sha256:[a-f0-9]{64}$`
	// +required
	Image string `json:"image"`

	// Release number on the Khoster side, for display and correlation.
	// +kubebuilder:validation:Minimum=0
	// +optional
	Release int32 `json:"release,omitempty"`

	// Public hostname, one level under mdlmr.fr (the Cloudflare certificate covers only one level).
	// +kubebuilder:validation:Pattern=`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.mdlmr\.fr$`
	// +required
	Hostname string `json:"hostname"`

	// Non-secret runtime environment variables.
	// +kubebuilder:validation:MaxItems=50
	// +listType=map
	// +listMapKey=name
	// +optional
	Env []EnvVar `json:"env,omitempty"`

	// SecretsRef mounts the secrets of the app, kept by Khoster in the Infisical project of the
	// tenants under /<tenant>/<app> (ADR 0016), through an ExternalSecret. The path is derived from
	// the namespace and the name: never from a field a commit could point elsewhere.
	// +optional
	SecretsRef bool `json:"secretsRef,omitempty"`
}

// EnvVar is a plain name/value pair. No valueFrom: secrets arrive in M6 through ExternalSecrets.
type EnvVar struct {
	// +kubebuilder:validation:Pattern=`^[A-Z_][A-Z0-9_]*$`
	// +required
	Name string `json:"name"`
	// +optional
	Value string `json:"value,omitempty"`
}

// AppStatus defines the observed state of an App.
type AppStatus struct {
	// +optional
	ObservedGeneration int64 `json:"observedGeneration,omitempty"`

	// Image of the Deployment once its rollout has fully completed.
	// +optional
	ObservedImage string `json:"observedImage,omitempty"`

	// +optional
	ReadyReplicas int32 `json:"readyReplicas,omitempty"`

	// +optional
	URL string `json:"url,omitempty"`

	// Ready and Progressing.
	// +listType=map
	// +listMapKey=type
	// +optional
	Conditions []metav1.Condition `json:"conditions,omitempty"`
}

// +kubebuilder:object:root=true
// +kubebuilder:subresource:status
// +kubebuilder:metadata:annotations="argocd.argoproj.io/sync-options=Delete=false,Prune=false"
// +kubebuilder:printcolumn:name="Type",type=string,JSONPath=`.spec.type`
// +kubebuilder:printcolumn:name="Release",type=integer,JSONPath=`.spec.release`
// +kubebuilder:printcolumn:name="URL",type=string,JSONPath=`.status.url`
// +kubebuilder:printcolumn:name="Ready",type=string,JSONPath=`.status.conditions[?(@.type=="Ready")].status`
// +kubebuilder:printcolumn:name="Age",type=date,JSONPath=`.metadata.creationTimestamp`

// App is a site hosted by Khoster, in a tenant namespace.
type App struct {
	metav1.TypeMeta `json:",inline"`
	// +optional
	metav1.ObjectMeta `json:"metadata,omitzero"`
	// +required
	Spec AppSpec `json:"spec"`
	// +optional
	Status AppStatus `json:"status,omitzero"`
}

// +kubebuilder:object:root=true

// AppList contains a list of App.
type AppList struct {
	metav1.TypeMeta `json:",inline"`
	metav1.ListMeta `json:"metadata,omitzero"`
	Items           []App `json:"items"`
}

// EnvVars converts the spec env to core env vars.
func (s AppSpec) EnvVars() []corev1.EnvVar {
	out := make([]corev1.EnvVar, 0, len(s.Env))
	for _, e := range s.Env {
		out = append(out, corev1.EnvVar{Name: e.Name, Value: e.Value})
	}
	return out
}

func init() {
	SchemeBuilder.Register(func(s *runtime.Scheme) error {
		s.AddKnownTypes(SchemeGroupVersion, &App{}, &AppList{})
		return nil
	})
}
