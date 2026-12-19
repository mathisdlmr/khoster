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
	"errors"
	"fmt"
	"maps"

	"k8s.io/apimachinery/pkg/runtime"
	"sigs.k8s.io/controller-runtime/pkg/client"
	"sigs.k8s.io/controller-runtime/pkg/controller/controllerutil"

	"github.com/mathisdlmr/khoster/apps/operator/internal/resources"
)

const (
	ConditionReady       = "Ready"
	ConditionProgressing = "Progressing"
)

// errNotManaged means an object with the expected name exists but was not created by the operator.
// The operator never takes over such an object (rule: only touch objects labelled managed-by).
var errNotManaged = errors.New("object exists and is not managed by khoster-operator")

// ensure creates or updates obj so that it matches what mutate sets, labels it as managed
// and makes owner its controller. It refuses to touch an existing object that lacks the managed-by label.
//
// ponytail: mutate overwrites whole specs, so an unchanged object still costs one no-op Update
// per reconcile (the apiserver keeps the resourceVersion, no watch event). Switch to server-side apply
// if the API load ever matters.
func ensure(ctx context.Context, c client.Client, scheme *runtime.Scheme, owner, obj client.Object, mutate func()) error {
	_, err := controllerutil.CreateOrUpdate(ctx, c, obj, func() error {
		if obj.GetResourceVersion() != "" && obj.GetLabels()[resources.ManagedByLabel] != resources.ManagedByValue {
			return fmt.Errorf("%s %s: %w", obj.GetObjectKind().GroupVersionKind().Kind, client.ObjectKeyFromObject(obj), errNotManaged)
		}
		mutate()
		return controllerutil.SetControllerReference(owner, obj, scheme)
	})
	return err
}

// mergeLabels adds want to the object's labels without dropping labels set by others.
func mergeLabels(obj client.Object, want map[string]string) {
	labels := obj.GetLabels()
	if labels == nil {
		labels = map[string]string{}
	}
	maps.Copy(labels, want)
	obj.SetLabels(labels)
}
