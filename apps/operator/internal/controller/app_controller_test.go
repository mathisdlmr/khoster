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

package controller

import (
	"context"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"
	networkingv1 "k8s.io/api/networking/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	"k8s.io/apimachinery/pkg/api/meta"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/types"
	"sigs.k8s.io/controller-runtime/pkg/reconcile"

	khosterv1alpha1 "github.com/mathisdlmr/khoster/apps/operator/api/v1alpha1"
	"github.com/mathisdlmr/khoster/apps/operator/internal/resources"
)

// Valid digests: the CRD rejects anything else.
const (
	imageV1 = "nginxinc/nginx-unprivileged@sha256:" + "1111111111111111111111111111111111111111111111111111111111111111"
	imageV2 = "nginxinc/nginx-unprivileged@sha256:" + "2222222222222222222222222222222222222222222222222222222222222222"
)

var _ = Describe("App controller", func() {
	ctx := context.Background()
	const ns = "tenant-carol"
	key := types.NamespacedName{Name: "hello", Namespace: ns}

	reconcileApp := func(k types.NamespacedName) {
		r := &AppReconciler{Client: k8sClient, Scheme: k8sClient.Scheme()}
		_, err := r.Reconcile(ctx, reconcile.Request{NamespacedName: k})
		Expect(err).NotTo(HaveOccurred())
	}

	BeforeEach(func() {
		_ = k8sClient.Create(ctx, &corev1.Namespace{ObjectMeta: metav1.ObjectMeta{Name: ns}})
	})

	It("creates the deployment, service and ingress, owned by the app", func() {
		app := &khosterv1alpha1.App{
			ObjectMeta: metav1.ObjectMeta{Name: "hello", Namespace: ns},
			Spec: khosterv1alpha1.AppSpec{
				Type: khosterv1alpha1.AppTypeStatic, Image: imageV1,
				Release: 1, Hostname: "hello-carol.mdlmr.fr",
			},
		}
		Expect(k8sClient.Create(ctx, app)).To(Succeed())
		reconcileApp(key)

		deploy := &appsv1.Deployment{}
		Expect(k8sClient.Get(ctx, key, deploy)).To(Succeed())
		Expect(deploy.Spec.Template.Spec.Containers[0].Image).To(Equal(imageV1))
		Expect(metav1.IsControlledBy(deploy, app)).To(BeTrue())

		svc := &corev1.Service{}
		Expect(k8sClient.Get(ctx, key, svc)).To(Succeed())
		Expect(svc.Spec.ClusterIP).NotTo(BeEmpty())

		ing := &networkingv1.Ingress{}
		Expect(k8sClient.Get(ctx, key, ing)).To(Succeed())
		Expect(ing.Spec.Rules[0].Host).To(Equal("hello-carol.mdlmr.fr"))

		// No kube-controller-manager in envtest: the Deployment never becomes available.
		Expect(k8sClient.Get(ctx, key, app)).To(Succeed())
		Expect(app.Status.URL).To(Equal("https://hello-carol.mdlmr.fr"))
		Expect(meta.IsStatusConditionTrue(app.Status.Conditions, ConditionProgressing)).To(BeTrue())
		Expect(meta.IsStatusConditionTrue(app.Status.Conditions, ConditionReady)).To(BeFalse())
	})

	It("rolls a new image out and keeps the service's allocated IP", func() {
		svc := &corev1.Service{}
		Expect(k8sClient.Get(ctx, key, svc)).To(Succeed())
		ip := svc.Spec.ClusterIP

		app := &khosterv1alpha1.App{}
		Expect(k8sClient.Get(ctx, key, app)).To(Succeed())
		app.Spec.Image = imageV2
		app.Spec.Release = 2
		Expect(k8sClient.Update(ctx, app)).To(Succeed())
		reconcileApp(key)
		reconcileApp(key) // idempotent: a second pass must not fail

		deploy := &appsv1.Deployment{}
		Expect(k8sClient.Get(ctx, key, deploy)).To(Succeed())
		Expect(deploy.Spec.Template.Spec.Containers[0].Image).To(Equal(imageV2))
		Expect(k8sClient.Get(ctx, key, svc)).To(Succeed())
		Expect(svc.Spec.ClusterIP).To(Equal(ip))
	})

	It("mounts the secrets of the app while secretsRef is set, and drops them after", func() {
		secretsKey := types.NamespacedName{Name: "hello-secrets", Namespace: ns}
		es := func() *unstructured.Unstructured {
			u := &unstructured.Unstructured{}
			u.SetGroupVersionKind(resources.ExternalSecretGVK)
			return u
		}
		setSecretsRef := func(on bool) {
			app := &khosterv1alpha1.App{}
			Expect(k8sClient.Get(ctx, key, app)).To(Succeed())
			app.Spec.SecretsRef = on
			Expect(k8sClient.Update(ctx, app)).To(Succeed())
			reconcileApp(key)
		}

		setSecretsRef(true)
		got := es()
		Expect(k8sClient.Get(ctx, secretsKey, got)).To(Succeed())
		finds, _, _ := unstructured.NestedSlice(got.Object, "spec", "dataFrom")
		Expect(finds).To(HaveLen(1))
		path, _, _ := unstructured.NestedString(finds[0].(map[string]any), "find", "path")
		Expect(path).To(Equal("/carol/hello"))
		app := &khosterv1alpha1.App{}
		Expect(k8sClient.Get(ctx, key, app)).To(Succeed())
		Expect(metav1.IsControlledBy(got, app)).To(BeTrue())
		deploy := &appsv1.Deployment{}
		Expect(k8sClient.Get(ctx, key, deploy)).To(Succeed())
		Expect(deploy.Spec.Template.Spec.Containers[0].EnvFrom[0].SecretRef.Name).To(Equal("hello-secrets"))

		// A default filled in by ESO is no change: the next pass leaves the object alone.
		Expect(unstructured.SetNestedField(finds[0].(map[string]any), "Default", "find", "conversionStrategy")).To(Succeed())
		Expect(unstructured.SetNestedSlice(got.Object, finds, "spec", "dataFrom")).To(Succeed())
		Expect(k8sClient.Update(ctx, got)).To(Succeed())
		version := got.GetResourceVersion()
		reconcileApp(key)
		Expect(k8sClient.Get(ctx, secretsKey, got)).To(Succeed())
		Expect(got.GetResourceVersion()).To(Equal(version))

		setSecretsRef(false)
		Expect(apierrors.IsNotFound(k8sClient.Get(ctx, secretsKey, es()))).To(BeTrue())
		Expect(k8sClient.Get(ctx, key, deploy)).To(Succeed())
		Expect(deploy.Spec.Template.Spec.Containers[0].EnvFrom).To(BeEmpty())
	})

	It("refuses an App outside a tenant namespace", func() {
		Expect(k8sClient.Create(ctx, &corev1.Namespace{ObjectMeta: metav1.ObjectMeta{Name: "elsewhere"}})).To(Succeed())
		app := &khosterv1alpha1.App{
			ObjectMeta: metav1.ObjectMeta{Name: "stray", Namespace: "elsewhere"},
			Spec: khosterv1alpha1.AppSpec{
				Type: khosterv1alpha1.AppTypeStatic, Image: imageV1, Hostname: "stray-x.mdlmr.fr",
			},
		}
		Expect(k8sClient.Create(ctx, app)).To(Succeed())
		k := types.NamespacedName{Name: "stray", Namespace: "elsewhere"}
		reconcileApp(k)

		Expect(k8sClient.Get(ctx, k, app)).To(Succeed())
		Expect(meta.FindStatusCondition(app.Status.Conditions, ConditionReady).Reason).To(Equal("InvalidNamespace"))
		Expect(k8sClient.Get(ctx, k, &appsv1.Deployment{})).NotTo(Succeed())
	})

	It("rejects a hostname that is not one level under mdlmr.fr", func() {
		app := &khosterv1alpha1.App{
			ObjectMeta: metav1.ObjectMeta{Name: "deep", Namespace: ns},
			Spec: khosterv1alpha1.AppSpec{
				Type: khosterv1alpha1.AppTypeStatic, Image: imageV1, Hostname: "a.b.mdlmr.fr",
			},
		}
		Expect(k8sClient.Create(ctx, app)).NotTo(Succeed())
	})

	It("rejects an image that is not pinned by digest", func() {
		for _, image := range []string{"nginxinc/nginx-unprivileged:stable", "img@sha256:abc", imageV1 + " "} {
			app := &khosterv1alpha1.App{
				ObjectMeta: metav1.ObjectMeta{Name: "tagged", Namespace: ns},
				Spec: khosterv1alpha1.AppSpec{
					Type: khosterv1alpha1.AppTypeStatic, Image: image, Hostname: "tagged-carol.mdlmr.fr",
				},
			}
			Expect(k8sClient.Create(ctx, app)).NotTo(Succeed(), image)
		}
	})

	It("refuses a hostname that does not belong to the app and its tenant", func() {
		for name, host := range map[string]string{"other": "portfolio-bob.mdlmr.fr", "argo": "argocd.mdlmr.fr"} {
			app := &khosterv1alpha1.App{
				ObjectMeta: metav1.ObjectMeta{Name: name, Namespace: ns},
				Spec:       khosterv1alpha1.AppSpec{Type: khosterv1alpha1.AppTypeStatic, Image: imageV1, Hostname: host},
			}
			Expect(k8sClient.Create(ctx, app)).To(Succeed())
			k := types.NamespacedName{Name: name, Namespace: ns}
			reconcileApp(k)

			Expect(k8sClient.Get(ctx, k, app)).To(Succeed())
			Expect(meta.FindStatusCondition(app.Status.Conditions, ConditionReady).Reason).To(Equal("InvalidHostname"))
			Expect(k8sClient.Get(ctx, k, &networkingv1.Ingress{})).NotTo(Succeed())
		}
	})
})
