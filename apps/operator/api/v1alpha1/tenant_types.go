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
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime"
)

// TenantQuota caps what a tenant namespace may request. CPU is never limited (homelab convention).
// Defaults: 4 apps at 128Mi/256Mi plus one pod of headroom for rolling updates.
type TenantQuota struct {
	// +kubebuilder:default="250m"
	// +optional
	RequestsCPU resource.Quantity `json:"requestsCpu,omitempty"`
	// +kubebuilder:default="640Mi"
	// +optional
	RequestsMemory resource.Quantity `json:"requestsMemory,omitempty"`
	// +kubebuilder:default="1280Mi"
	// +optional
	LimitsMemory resource.Quantity `json:"limitsMemory,omitempty"`
	// +kubebuilder:default=5
	// +kubebuilder:validation:Minimum=1
	// +optional
	Pods int32 `json:"pods,omitempty"`
}

// TenantSpec defines the desired state of a Khoster tenant (one user).
type TenantSpec struct {
	// +kubebuilder:validation:MaxLength=64
	// +optional
	DisplayName string `json:"displayName,omitempty"`

	// +kubebuilder:default={}
	// +optional
	Quota TenantQuota `json:"quota,omitzero"`
}

// TenantStatus defines the observed state of a Tenant.
type TenantStatus struct {
	// Namespace created for this tenant: tenant-<name>.
	// +optional
	Namespace string `json:"namespace,omitempty"`

	// +optional
	ObservedGeneration int64 `json:"observedGeneration,omitempty"`

	// +listType=map
	// +listMapKey=type
	// +optional
	Conditions []metav1.Condition `json:"conditions,omitempty"`
}

// +kubebuilder:object:root=true
// +kubebuilder:subresource:status
// +kubebuilder:metadata:annotations="argocd.argoproj.io/sync-options=Delete=false,Prune=false"
// +kubebuilder:resource:scope=Cluster
// +kubebuilder:printcolumn:name="Namespace",type=string,JSONPath=`.status.namespace`
// +kubebuilder:printcolumn:name="Ready",type=string,JSONPath=`.status.conditions[?(@.type=="Ready")].status`
// +kubebuilder:printcolumn:name="Age",type=date,JSONPath=`.metadata.creationTimestamp`
// +kubebuilder:validation:XValidation:rule="self.metadata.name.matches('^[a-z][a-z0-9]{1,19}$')",message="name must be a user slug matching ^[a-z][a-z0-9]{1,19}$"

// Tenant is a Khoster user. It owns the namespace tenant-<name> and everything in it.
type Tenant struct {
	metav1.TypeMeta `json:",inline"`
	// +optional
	metav1.ObjectMeta `json:"metadata,omitzero"`
	// +required
	Spec TenantSpec `json:"spec"`
	// +optional
	Status TenantStatus `json:"status,omitzero"`
}

// +kubebuilder:object:root=true

// TenantList contains a list of Tenant.
type TenantList struct {
	metav1.TypeMeta `json:",inline"`
	metav1.ListMeta `json:"metadata,omitzero"`
	Items           []Tenant `json:"items"`
}

func init() {
	SchemeBuilder.Register(func(s *runtime.Scheme) error {
		s.AddKnownTypes(SchemeGroupVersion, &Tenant{}, &TenantList{})
		return nil
	})
}
