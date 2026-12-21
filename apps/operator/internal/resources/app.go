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

package resources

import (
	"fmt"
	"strings"

	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"
	networkingv1 "k8s.io/api/networking/v1"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/apimachinery/pkg/util/intstr"
	"k8s.io/utils/ptr"

	khosterv1alpha1 "github.com/mathisdlmr/khoster/apps/operator/api/v1alpha1"
)

const (
	ContainerName  = "app"
	PortName       = "http"
	ContainerPort  = 8080
	IngressClass   = "traefik"
	TraefikTLSAnno = "traefik.ingress.kubernetes.io/router.tls"

	tmpDir = "/tmp"

	// PullSecretName is written in every tenant namespace by the chart's ClusterExternalSecret
	// (tenant images are private on GHCR). The operator only references it, it never reads Secrets.
	PullSecretName = "ghcr-pull-secret"

	// ProgressDeadlineSeconds after which a stuck rollout is reported as RolloutFailed.
	ProgressDeadlineSeconds = 300
)

// Fixed size for every app in v1 (spec 02-operator, "Ressources").
var (
	AppCPURequest    = resource.MustParse("50m")
	AppMemoryRequest = resource.MustParse("128Mi")
	AppMemoryLimit   = resource.MustParse("256Mi")
)

type runtimeProfile struct {
	uid      int64
	writable []string // emptyDir mounts, the root filesystem is read-only
}

// profiles match the Dockerfiles of khoster-builds/templates: nginx-unprivileged (uid 101) or next start (uid 1000).
var profiles = map[khosterv1alpha1.AppType]runtimeProfile{
	khosterv1alpha1.AppTypeStatic: {uid: 101, writable: []string{tmpDir, "/var/cache/nginx"}},
	khosterv1alpha1.AppTypeReact:  {uid: 101, writable: []string{tmpDir, "/var/cache/nginx"}},
	khosterv1alpha1.AppTypeNextJS: {uid: 1000, writable: []string{tmpDir, "/app/.next/cache"}},
}

// AppLabels are set on every object derived from an App; the selector uses the first two only.
func AppLabels(a *khosterv1alpha1.App) map[string]string {
	return map[string]string{
		"app.kubernetes.io/name":     a.Name,
		AppLabel:                     a.Name,
		ManagedByLabel:               ManagedByValue,
		"app.kubernetes.io/version":  fmt.Sprintf("release-%d", a.Spec.Release),
		"app.kubernetes.io/part-of":  "khoster",
		"app.kubernetes.io/instance": a.Namespace + "-" + a.Name,
	}
}

func selectorLabels(a *khosterv1alpha1.App) map[string]string {
	return map[string]string{"app.kubernetes.io/name": a.Name, AppLabel: a.Name}
}

func objectMeta(a *khosterv1alpha1.App) metav1.ObjectMeta {
	return metav1.ObjectMeta{Name: a.Name, Namespace: a.Namespace, Labels: AppLabels(a)}
}

// Deployment runs the site with the security context imposed by the platform.
// Nothing here is user-configurable except the image and plain env vars.
func Deployment(a *khosterv1alpha1.App) *appsv1.Deployment {
	p, ok := profiles[a.Spec.Type]
	if !ok {
		p = profiles[khosterv1alpha1.AppTypeStatic] // unreachable: the CRD enum rejects unknown types
	}

	volumes := make([]corev1.Volume, 0, len(p.writable))
	mounts := make([]corev1.VolumeMount, 0, len(p.writable))
	for i, path := range p.writable {
		name := fmt.Sprintf("writable-%d", i)
		volumes = append(volumes, corev1.Volume{Name: name, VolumeSource: corev1.VolumeSource{
			EmptyDir: &corev1.EmptyDirVolumeSource{SizeLimit: new(resource.MustParse("64Mi"))},
		}})
		mounts = append(mounts, corev1.VolumeMount{Name: name, MountPath: path})
	}

	probe := func(initialDelay int32) *corev1.Probe {
		return &corev1.Probe{
			ProbeHandler:        corev1.ProbeHandler{HTTPGet: &corev1.HTTPGetAction{Path: "/", Port: intstr.FromString(PortName)}},
			InitialDelaySeconds: initialDelay,
			PeriodSeconds:       10,
			TimeoutSeconds:      3,
			FailureThreshold:    3,
		}
	}

	return &appsv1.Deployment{
		ObjectMeta: objectMeta(a),
		Spec: appsv1.DeploymentSpec{
			Replicas:                ptr.To[int32](1),
			RevisionHistoryLimit:    ptr.To[int32](3),
			ProgressDeadlineSeconds: ptr.To[int32](ProgressDeadlineSeconds),
			Selector:                &metav1.LabelSelector{MatchLabels: selectorLabels(a)},
			Strategy: appsv1.DeploymentStrategy{
				Type: appsv1.RollingUpdateDeploymentStrategyType,
				RollingUpdate: &appsv1.RollingUpdateDeployment{
					MaxSurge:       new(intstr.FromInt32(1)),
					MaxUnavailable: new(intstr.FromInt32(0)),
				},
			},
			Template: corev1.PodTemplateSpec{
				ObjectMeta: metav1.ObjectMeta{Labels: AppLabels(a)},
				Spec: corev1.PodSpec{
					AutomountServiceAccountToken: new(false),
					EnableServiceLinks:           new(false),
					ImagePullSecrets:             []corev1.LocalObjectReference{{Name: PullSecretName}},
					SecurityContext: &corev1.PodSecurityContext{
						RunAsNonRoot:   new(true),
						RunAsUser:      new(p.uid),
						RunAsGroup:     new(p.uid),
						SeccompProfile: &corev1.SeccompProfile{Type: corev1.SeccompProfileTypeRuntimeDefault},
					},
					Containers: []corev1.Container{{
						Name:            ContainerName,
						Image:           a.Spec.Image,
						ImagePullPolicy: corev1.PullIfNotPresent,
						Ports:           []corev1.ContainerPort{{Name: PortName, ContainerPort: ContainerPort, Protocol: corev1.ProtocolTCP}},
						Env:             a.Spec.EnvVars(),
						EnvFrom:         envFrom(a),
						Resources: corev1.ResourceRequirements{
							Requests: corev1.ResourceList{corev1.ResourceCPU: AppCPURequest, corev1.ResourceMemory: AppMemoryRequest},
							Limits:   corev1.ResourceList{corev1.ResourceMemory: AppMemoryLimit},
						},
						ReadinessProbe: probe(2),
						LivenessProbe:  probe(10),
						SecurityContext: &corev1.SecurityContext{
							AllowPrivilegeEscalation: new(false),
							ReadOnlyRootFilesystem:   new(true),
							Capabilities:             &corev1.Capabilities{Drop: []corev1.Capability{"ALL"}},
						},
						VolumeMounts: mounts,
					}},
					Volumes: volumes,
				},
			},
		},
	}
}

// envFrom mounts the Secret written by ESO. The pod waits for it (CreateContainerConfigError) on
// a first sync: starting without its secrets would be worse.
func envFrom(a *khosterv1alpha1.App) []corev1.EnvFromSource {
	if !a.Spec.SecretsRef {
		return nil
	}
	return []corev1.EnvFromSource{{SecretRef: &corev1.SecretEnvSource{
		LocalObjectReference: corev1.LocalObjectReference{Name: SecretsName(a)},
	}}}
}

// Service exposes the site inside the namespace on port 80.
func Service(a *khosterv1alpha1.App) *corev1.Service {
	return &corev1.Service{
		ObjectMeta: objectMeta(a),
		Spec: corev1.ServiceSpec{
			Type:     corev1.ServiceTypeClusterIP,
			Selector: selectorLabels(a),
			Ports: []corev1.ServicePort{{
				Name: PortName, Port: 80, TargetPort: intstr.FromString(PortName), Protocol: corev1.ProtocolTCP,
			}},
		},
	}
}

// Ingress publishes the site. No tls block: Traefik serves the homelab wildcard certificate.
// No explicit priority: the homelab catch-all redirect uses priority 1.
func Ingress(a *khosterv1alpha1.App) *networkingv1.Ingress {
	meta := objectMeta(a)
	meta.Annotations = map[string]string{TraefikTLSAnno: "true"}
	return &networkingv1.Ingress{
		ObjectMeta: meta,
		Spec: networkingv1.IngressSpec{
			IngressClassName: new(IngressClass),
			Rules: []networkingv1.IngressRule{{
				Host: a.Spec.Hostname,
				IngressRuleValue: networkingv1.IngressRuleValue{HTTP: &networkingv1.HTTPIngressRuleValue{
					Paths: []networkingv1.HTTPIngressPath{{
						Path:     "/",
						PathType: ptr.To(networkingv1.PathTypePrefix),
						Backend: networkingv1.IngressBackend{Service: &networkingv1.IngressServiceBackend{
							Name: a.Name, Port: networkingv1.ServiceBackendPort{Name: PortName},
						}},
					}},
				}},
			}},
		},
	}
}

// URL is the public address shown to users.
func URL(a *khosterv1alpha1.App) string { return "https://" + a.Spec.Hostname }

// fieldName is the "name" key of unstructured objects (goconst).
const fieldName = "name"

// ExternalSecretGVK is handled as unstructured: the ESO Go module is not worth its dependency tree.
var ExternalSecretGVK = schema.GroupVersionKind{Group: "external-secrets.io", Version: "v1", Kind: "ExternalSecret"}

const (
	// SecretStoreName is the ClusterSecretStore of the tenants' Infisical project (homelab repo).
	SecretStoreName = "infisical-tenants"
	// SecretsRefreshInterval is how often ESO reads Infisical again: a changed secret reaches the
	// pod at the next rollout after that (ADR 0016).
	SecretsRefreshInterval = "5m"
)

// SecretsName names the ExternalSecret of an App and the Secret ESO writes from it.
func SecretsName(a *khosterv1alpha1.App) string { return a.Name + "-secrets" }

// ExternalSecret copies every secret of the app folder /<tenant>/<app> into the Secret mounted by the Deployment.
func ExternalSecret(a *khosterv1alpha1.App) *unstructured.Unstructured {
	tenant := strings.TrimPrefix(a.Namespace, NamespacePrefix)
	u := &unstructured.Unstructured{Object: map[string]any{
		"spec": map[string]any{
			"refreshInterval": SecretsRefreshInterval,
			"secretStoreRef":  map[string]any{"kind": "ClusterSecretStore", fieldName: SecretStoreName},
			"target": map[string]any{
				fieldName: SecretsName(a),
				// Owner: the Secret goes with the ExternalSecret (secretsRef off, App deleted).
				// Retain: deleting the last secret in Infisical does not empty it under a running
				// pod; the change applies at the next deployment, like any other (ADR 0016).
				"creationPolicy": "Owner",
				"deletionPolicy": "Retain",
			},
			"dataFrom": []any{map[string]any{"find": map[string]any{
				"path":    "/" + tenant + "/" + a.Name,
				fieldName: map[string]any{"regexp": ".*"},
			}}},
		},
	}}
	u.SetGroupVersionKind(ExternalSecretGVK)
	u.SetName(SecretsName(a))
	u.SetNamespace(a.Namespace)
	u.SetLabels(AppLabels(a))
	return u
}
